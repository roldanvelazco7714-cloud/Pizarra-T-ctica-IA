import { lazy, Suspense, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  BookOpen,
  Settings,
  Sparkles,
  RotateCw,
  Trash2,
  WifiOff,
  CheckCircle2,
  X,
  Lock,
  Unlock,
  Minus,
  Plus,
  Clapperboard,
  PenTool,
  FilePlus2,
  Box,
  LogOut,
  FlipHorizontal2,
  Crown,
  Compass,
  Pencil,
} from 'lucide-react';
import {
  AnimationFrame,
  BoardState,
  BoardWorkMode,
  EquipmentType,
  GeminiExerciseResponse,
  GeminiScenario,
  PitchArrow,
  PitchMode,
  PitchPlayer,
  PitchTextAnnotation,
  PitchZone,
  SavedExercise,
  SelectedBoardItem,
  SquadPlayer,
  TacticalSystem,
  TeamAppearance,
  TeamId,
  ToolMode,
  TrainerProfile,
  ZoneShapeMode,
  ZoneStrokeStyle,
} from './types/tactical';
import { INITIAL_BOARD_STATE } from './data/defaultData';
import { applySystemToTeam } from './utils/formations';
import { clampNormX, clampNormY } from './utils/coordinates';
import { computeBallVisualOffsetPx } from './utils/drawingGeometry';
import {
  addTextAnnotationToState,
  addValidatedZoneToState,
  applyTeamFormationInState,
  cloneActiveFrameInState,
  createPristineBoardState,
  deleteTextAnnotationInState,
  flipBoardState180,
  remapBoardStateForPitchModeChange,
  moveBallInState,
  moveEquipmentInState,
  movePlayerInState,
  moveTextAnnotationInState,
  placeSquadPlayerInState,
  removeTeamFromBoardState,
  resolveInterpolatedSample,
  restoreTeamToBoardState,
  rotateEquipmentInState,
  scaleEquipmentInState,
  setBallTrajectoryInState,
  setBoardWorkModeInState,
  toggleBallAnchorInState,
  toggleEquipmentAnchorInState,
  togglePlayerAnchorInState,
  toggleShowPlayerNamesInState,
  toggleTextAnchorInState,
  updateArrowInState,
  updateZoneInState,
} from './engine/animationEngine';
import { isHalfOrAreaMode } from './utils/pitchOverlays';
import {
  clampEquipmentScale,
  sanitizeBoardState,
} from './engine/polygonValidation';
import { compileAiScenarioToBoardState } from './engine/aiScenarioMapper';
import {
  AnchoredScenario,
  readAnchoredScenarioFromStorage,
  saveAnchoredScenarioToStorage,
} from './engine/anchoredScenarioMemory';
import { useBoardPlayback } from './hooks/useBoardPlayback';
import {
  createDefaultTrainerProfile,
  ensureTrainerProfiles,
  localProfilePersistenceAdapter,
  upsertTrainerProfile,
} from './utils/profileStorage';
import {
  ParsedVoiceTactics,
  synthesizeBoardFromVoiceTokens,
} from './services/voiceTacticalParser';
import {
  loadBoardState,
  loadCustomSystems,
  loadExerciseLibrary,
  loadSquad,
  saveBoardState,
  saveCustomSystems,
  saveExerciseLibrary,
  saveSquad,
} from './utils/storage';
import { buildPlayerPhotoMap } from './utils/imageCompression';
import { useAuth } from './context/AuthContext';
import { PitchSVG, clientToNormCoords, isClientInsideSvgPitch } from './components/PitchSVG';
import type { Pitch3DViewHandle } from './components/Pitch3DView';
import type { AiPanelSessionSummary } from './components/AiAssistantPanel';
import { FieldSelectorPopover } from './components/FieldSelectorPopover';
import { ExportMenuPopover } from './components/ExportMenuPopover';
import {
  OnboardingMissionsTour,
  shouldAutoOpenOnboardingMissions,
} from './components/OnboardingMissionsTour';
import { EQUIPMENT_CATALOG } from './components/EquipmentSelectorPopover';
import { PlayerDock } from './components/PlayerDock';
import { JOKER_COLOR_PALETTE, JokerColorOption } from './components/JokersPopover';
import { LeftToolbar } from './components/LeftToolbar';
import { TimelineBar } from './components/TimelineBar';

const Pitch3DView = lazy(() =>
  import('./components/Pitch3DView').then((m) => ({ default: m.Pitch3DView }))
);
const AiAssistantPanel = lazy(() =>
  import('./components/AiAssistantPanel').then((m) => ({ default: m.AiAssistantPanel }))
);
const SquadModal = lazy(() =>
  import('./components/Modals/SquadModal').then((m) => ({ default: m.SquadModal }))
);
const FormationsModal = lazy(() =>
  import('./components/Modals/FormationsModal').then((m) => ({ default: m.FormationsModal }))
);
const LibraryModal = lazy(() =>
  import('./components/Modals/LibraryModal').then((m) => ({ default: m.LibraryModal }))
);
const SettingsModal = lazy(() =>
  import('./components/Modals/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const PdfExportModal = lazy(() =>
  import('./components/Modals/PdfExportModal').then((m) => ({ default: m.PdfExportModal }))
);
const ConfirmNewProjectModal = lazy(() =>
  import('./components/Modals/ConfirmNewProjectModal').then((m) => ({
    default: m.ConfirmNewProjectModal,
  }))
);
const UpgradeProModal = lazy(() =>
  import('./components/Modals/UpgradeProModal').then((m) => ({
    default: m.UpgradeProModal,
  }))
);

type WorkspaceUndoEntry =
  | { kind: 'restore-team'; frameId: string; team: TeamId; players: PitchPlayer[] }
  | { kind: 'drawing' };

type ToastPayload = {
  message: string;
  canUndo?: boolean;
};

type ExternalDragPayload =
  | {
      kind: 'player';
      player: SquadPlayer;
      x: number;
      y: number;
      pointerId?: number;
      releaseCapture?: () => void;
    }
  | {
      kind: 'equipment';
      eqType: EquipmentType;
      x: number;
      y: number;
      pointerId?: number;
      releaseCapture?: () => void;
    };

const SMART_ARROW_PLAYER_CAPTURE_RADIUS = 4.8;
const SMART_ARROW_BALL_CAPTURE_RADIUS = 5.2;
const SMART_ARROW_POSSESSOR_BALL_RADIUS = 5.8;
const SMART_ARROW_MAX_FRAMES = 30;

export interface SmartArrowResult {
  nextState: BoardState;
  linkedTarget: 'player' | 'ball' | null;
  targetStepNumber: number | null;
}

/**
 * Links manual arrows drawn in Animation Mode to `Paso actual + 1`:
 * - Desmarque ('movimiento'), Curva ('curva_flecha'), Zig-Zag ('zigzag') born on a player
 *   create/update the next frame moving that player to (x2, y2) while keeping curve/zigzag geometry.
 * - Pase ('pase') born on a ball or its possessor creates/updates the next frame moving
 *   the ball to (x2, y2).
 * - In Static Mode or when born in empty space, leaves the arrow strictly as visual drawing.
 */
export function applySmartArrowToBoardState(
  prev: BoardState,
  arrowDraft: Omit<PitchArrow, 'id'>,
  arrowId = `arr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`
): SmartArrowResult {
  const frames = prev.frames;
  const activeIdx = Math.min(Math.max(0, prev.activeFrameIndex), Math.max(0, frames.length - 1));
  const activeFrame = frames[activeIdx];
  if (!activeFrame) {
    return { nextState: prev, linkedTarget: null, targetStepNumber: null };
  }

  const baseArrow: PitchArrow = { ...arrowDraft, id: arrowId };
  const isAnimationMode = prev.boardMode !== 'static';

  const commitPureDrawing = (): SmartArrowResult => ({
    nextState: {
      ...prev,
      frames: frames.map((f, idx) =>
        idx === activeIdx ? { ...f, flechas: [...f.flechas, baseArrow] } : f
      ),
    },
    linkedTarget: null,
    targetStepNumber: null,
  });

  if (!isAnimationMode) {
    return commitPureDrawing();
  }

  const endX = clampNormX(baseArrow.x2);
  const endY = clampNormY(baseArrow.y2);

  const ensureNextFrame = (
    updatedActiveFrame: AnimationFrame
  ): { nextFrames: AnimationFrame[]; nextIdx: number } | null => {
    const nextIdx = activeIdx + 1;
    if (nextIdx < frames.length) {
      const clonedNext = JSON.parse(JSON.stringify(frames[nextIdx])) as AnimationFrame;
      const nextFrames = frames.map((f, idx) =>
        idx === activeIdx ? updatedActiveFrame : idx === nextIdx ? clonedNext : f
      );
      return { nextFrames, nextIdx };
    }
    if (frames.length >= SMART_ARROW_MAX_FRAMES) {
      return null;
    }
    const createdNext: AnimationFrame = {
      id: `frame-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      paso: nextIdx + 1,
      jugadores: JSON.parse(JSON.stringify(updatedActiveFrame.jugadores)),
      pelotas: JSON.parse(JSON.stringify(updatedActiveFrame.pelotas)),
      flechas: [],
      zonas: JSON.parse(JSON.stringify(updatedActiveFrame.zonas)),
      textos: JSON.parse(JSON.stringify(updatedActiveFrame.textos)),
    };
    const nextFrames = [
      ...frames.slice(0, activeIdx),
      updatedActiveFrame,
      createdNext,
      ...frames.slice(activeIdx + 1),
    ].map((f, idx) => ({ ...f, paso: idx + 1 }));
    return { nextFrames, nextIdx };
  };

  // Case 1: Desmarque / Curva / Zig-Zag with strict player/ball decoupling
  if (
    baseArrow.tipo === 'movimiento' ||
    baseArrow.tipo === 'curva_flecha' ||
    baseArrow.tipo === 'zigzag'
  ) {
    const isDecoupledTrajectory =
      baseArrow.tipo === 'zigzag' || baseArrow.tipo === 'curva_flecha';

    let matchedPlayer: PitchPlayer | null = null;
    let bestPlayerDist = Infinity;
    for (const p of activeFrame.jugadores) {
      const d = Math.hypot(p.x - baseArrow.x1, p.y - baseArrow.y1);
      if (d <= SMART_ARROW_PLAYER_CAPTURE_RADIUS && d < bestPlayerDist) {
        bestPlayerDist = d;
        matchedPlayer = p;
      }
    }

    let matchedTrajectoryBall: AnimationFrame['pelotas'][number] | null = null;
    let bestVisualBallDist = Infinity;
    if (isDecoupledTrajectory) {
      let bestBallDist = Infinity;
      for (const b of activeFrame.pelotas) {
        if (b.anchored) continue;
        const visOff = computeBallVisualOffsetPx(b, activeFrame.jugadores, activeFrame.flechas);
        const dRawArrow = Math.hypot(b.x - baseArrow.x1, b.y - baseArrow.y1);
        const dVisArrow = Math.hypot(
          visOff.visualXNorm - baseArrow.x1,
          visOff.visualYNorm - baseArrow.y1
        );
        const dArrow = Math.min(dRawArrow, dVisArrow);
        const dPlayer = matchedPlayer
          ? Math.hypot(b.x - matchedPlayer.x, b.y - matchedPlayer.y)
          : Infinity;
        if (
          (dArrow <= SMART_ARROW_BALL_CAPTURE_RADIUS ||
            dPlayer <= SMART_ARROW_POSSESSOR_BALL_RADIUS) &&
          Math.min(dArrow, dPlayer) < bestBallDist
        ) {
          bestBallDist = Math.min(dArrow, dPlayer);
          bestVisualBallDist = dVisArrow;
          matchedTrajectoryBall = b;
        }
      }

      // Total decoupling: if the coach drew a curved/zig-zag arrow directly from the visually
      // offset ball OR the player already has a straight movement vector in this frame, keep
      // the player's straight vector untouched and attach the curve/zig-zag STRICTLY to the ball!
      if (matchedPlayer && matchedTrajectoryBall) {
        const playerAlreadyHasStraightMove = activeFrame.flechas.some(
          (existing) =>
            existing.tipo === 'movimiento' &&
            Math.hypot(existing.x1 - matchedPlayer!.x, existing.y1 - matchedPlayer!.y) <=
              SMART_ARROW_PLAYER_CAPTURE_RADIUS
        );
        const startedDirectlyOnVisualBall =
          bestVisualBallDist <= 3.2 && bestVisualBallDist + 0.7 < bestPlayerDist;
        if (playerAlreadyHasStraightMove || startedDirectlyOnVisualBall) {
          matchedPlayer = null;
        }
      }
    }

    if (!matchedPlayer && !matchedTrajectoryBall) {
      return commitPureDrawing();
    }

    const storedArrow: PitchArrow = matchedTrajectoryBall
      ? { ...baseArrow, linkedBallId: matchedTrajectoryBall.id }
      : baseArrow;

    const updatedActiveFrame: AnimationFrame = {
      ...activeFrame,
      flechas: [...activeFrame.flechas, storedArrow],
    };
    const ensured = ensureNextFrame(updatedActiveFrame);
    if (!ensured) {
      return commitPureDrawing();
    }

    const { nextFrames, nextIdx } = ensured;
    const targetFrame = nextFrames[nextIdx];
    const activePlayerIds = new Set(activeFrame.jugadores.map((p) => p.id));
    const activeBallIds = new Set(activeFrame.pelotas.map((b) => b.id));

    // Strict entity isolation on zig-zag & curved arrows:
    // - Solo pelota (!matchedPlayer && matchedTrajectoryBall): NEVER overwrite/spawn ghost players.
    // - Solo jugador (matchedPlayer && !matchedTrajectoryBall): NEVER spawn/move balls.
    // - Jugador + pelota: move both together with preserved foot offset.
    const baseTargetPlayers =
      isDecoupledTrajectory && !matchedPlayer
        ? targetFrame.jugadores.filter((p) => activePlayerIds.has(p.id))
        : targetFrame.jugadores;

    const updatedPlayers = matchedPlayer
      ? baseTargetPlayers.some((p) => p.id === matchedPlayer!.id)
        ? baseTargetPlayers.map((p) =>
            p.id === matchedPlayer!.id ? { ...p, x: endX, y: endY } : p
          )
        : [...baseTargetPlayers, { ...matchedPlayer, x: endX, y: endY }]
      : baseTargetPlayers;

    let updatedBalls =
      isDecoupledTrajectory && !matchedTrajectoryBall
        ? targetFrame.pelotas.filter((b) => activeBallIds.has(b.id))
        : targetFrame.pelotas;

    if (matchedTrajectoryBall) {
      const ballDestX = matchedPlayer
        ? clampNormX(endX + (matchedTrajectoryBall.x - matchedPlayer.x))
        : endX;
      const ballDestY = matchedPlayer
        ? clampNormY(endY + (matchedTrajectoryBall.y - matchedPlayer.y))
        : endY;
      updatedBalls = updatedBalls.some((b) => b.id === matchedTrajectoryBall!.id)
        ? updatedBalls.map((b) =>
            b.id === matchedTrajectoryBall!.id
              ? { ...b, x: ballDestX, y: ballDestY, anchored: false }
              : b
          )
        : [
            ...updatedBalls,
            { ...matchedTrajectoryBall, x: ballDestX, y: ballDestY, anchored: false },
          ];
    }

    nextFrames[nextIdx] = {
      ...targetFrame,
      jugadores: updatedPlayers,
      pelotas: updatedBalls,
    };

    return {
      nextState: {
        ...prev,
        frames: nextFrames,
      },
      linkedTarget: matchedPlayer ? 'player' : 'ball',
      targetStepNumber: nextIdx + 1,
    };
  }

  // Case 2: Pase born on a ball (raw or visually offset) or on the current possessor of a ball
  if (baseArrow.tipo === 'pase') {
    let matchedBall = activeFrame.pelotas.reduce<
      { ball: AnimationFrame['pelotas'][number]; dist: number } | null
    >((best, b) => {
      const visOff = computeBallVisualOffsetPx(b, activeFrame.jugadores, activeFrame.flechas);
      const d = Math.min(
        Math.hypot(b.x - baseArrow.x1, b.y - baseArrow.y1),
        Math.hypot(visOff.visualXNorm - baseArrow.x1, visOff.visualYNorm - baseArrow.y1)
      );
      if (d <= SMART_ARROW_BALL_CAPTURE_RADIUS && (!best || d < best.dist)) {
        return { ball: b, dist: d };
      }
      return best;
    }, null)?.ball ?? null;

    if (!matchedBall) {
      let originPlayer: PitchPlayer | null = null;
      let bestPlayerDist = Infinity;
      for (const p of activeFrame.jugadores) {
        const d = Math.hypot(p.x - baseArrow.x1, p.y - baseArrow.y1);
        if (d <= SMART_ARROW_PLAYER_CAPTURE_RADIUS && d < bestPlayerDist) {
          bestPlayerDist = d;
          originPlayer = p;
        }
      }
      if (originPlayer) {
        let bestBallDist = Infinity;
        for (const b of activeFrame.pelotas) {
          const d = Math.hypot(b.x - originPlayer.x, b.y - originPlayer.y);
          if (d <= SMART_ARROW_POSSESSOR_BALL_RADIUS && d < bestBallDist) {
            bestBallDist = d;
            matchedBall = b;
          }
        }
      }
    }

    if (!matchedBall) {
      return commitPureDrawing();
    }

    const linkedArrow: PitchArrow = {
      ...baseArrow,
      linkedBallId: matchedBall.id,
    };
    const updatedActiveFrame: AnimationFrame = {
      ...activeFrame,
      flechas: [...activeFrame.flechas, linkedArrow],
    };
    const ensured = ensureNextFrame(updatedActiveFrame);
    if (!ensured) {
      return commitPureDrawing();
    }

    const { nextFrames, nextIdx } = ensured;
    const targetFrame = nextFrames[nextIdx];
    const hasBallInNext = targetFrame.pelotas.some((b) => b.id === matchedBall!.id);
    const updatedBalls = hasBallInNext
      ? targetFrame.pelotas.map((b) =>
          b.id === matchedBall!.id
            ? {
                ...b,
                x: endX,
                y: endY,
                anchored: false,
                ...(linkedArrow.trajectory ? { trajectory: linkedArrow.trajectory } : {}),
              }
            : b
        )
      : [
          ...targetFrame.pelotas,
          {
            ...matchedBall,
            x: endX,
            y: endY,
            anchored: false,
            ...(linkedArrow.trajectory ? { trajectory: linkedArrow.trajectory } : {}),
          },
        ];

    nextFrames[nextIdx] = {
      ...targetFrame,
      pelotas: updatedBalls,
    };

    return {
      nextState: {
        ...prev,
        frames: nextFrames,
      },
      linkedTarget: 'ball',
      targetStepNumber: nextIdx + 1,
    };
  }

  return commitPureDrawing();
}

export function TacticalWorkspace() {
  const {
    account,
    signOutUser,
    canUseFeature,
    consumeFeature,
    openUpgradeModal,
    upgradeModalFeature,
    closeUpgradeModal,
  } = useAuth();

  // Persistent States & Modular Trainer Profile Bootstrapping (Directive 11)
  const initialProfileBoot = useRef<{
    profiles: TrainerProfile[];
    activeProfile: TrainerProfile;
  } | null>(null);
  if (!initialProfileBoot.current) {
    initialProfileBoot.current = ensureTrainerProfiles({
      boardState: loadBoardState(),
      squad: loadSquad(),
      customSystems: loadCustomSystems(),
      library: loadExerciseLibrary(),
    });
  }

  const [profiles, setProfiles] = useState<TrainerProfile[]>(
    () => initialProfileBoot.current!.profiles
  );
  const [activeProfileId, setActiveProfileId] = useState<string>(
    () => initialProfileBoot.current!.activeProfile.id
  );
  const [squad, setSquad] = useState<SquadPlayer[]>(
    () => initialProfileBoot.current!.activeProfile.squad
  );
  const [customSystems, setCustomSystems] = useState<TacticalSystem[]>(
    () => initialProfileBoot.current!.activeProfile.customSystems
  );
  const [library, setLibrary] = useState<SavedExercise[]>(
    () => initialProfileBoot.current!.activeProfile.library
  );
  const [boardState, setBoardState] = useState<BoardState>(
    () => initialProfileBoot.current!.activeProfile.boardState
  );
  const [smartPassingEnabled, setSmartPassingEnabled] = useState<boolean>(
    () => initialProfileBoot.current!.activeProfile.preferences.smartPassingEnabled
  );

  const activeProfile =
    profiles.find((p) => p.id === activeProfileId) || profiles[0];

  // Tool & UI States
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [toolMode, setToolMode] = useState<ToolMode>('mover');
  const [placementEquipment, setPlacementEquipment] = useState<EquipmentType | null>(null);
  const [zoneShape, setZoneShape] = useState<ZoneShapeMode>('polygon');
  const [drawColor, setDrawColor] = useState<string>('#ffffff');
  const [shapeFillColor, setShapeFillColor] = useState<string>('#4ade80');
  const [shapeStrokeColor, setShapeStrokeColor] = useState<string>('#ffffff');
  const [shapeFillOpacity, setShapeFillOpacity] = useState<number>(0.24);
  const [shapeStrokeStyle, setShapeStrokeStyle] = useState<ZoneStrokeStyle>('dashed');
  const [selectedItem, setSelectedItem] = useState<SelectedBoardItem | null>(null);

  const [isAiOpen, setIsAiOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [hasMountedAiPanel, setHasMountedAiPanel] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [aiSessionSummary, setAiSessionSummary] = useState<AiPanelSessionSummary>({
    hasSession: false,
    scenarioCount: 0,
    activeScenarioName: null,
    editingVariantName: null,
    isLoading: false,
  });

  useEffect(() => {
    if (isAiOpen) {
      setHasMountedAiPanel(true);
    }
  }, [isAiOpen]);

  // Modals
  const [squadModalOpen, setSquadModalOpen] = useState(false);
  const [formationsModalOpen, setFormationsModalOpen] = useState(false);
  const [libraryModalOpen, setLibraryModalOpen] = useState(false);
  const [activeJokerColor, setActiveJokerColor] = useState<JokerColorOption>(
    JOKER_COLOR_PALETTE[0]
  );
  const [currentAnchoredScenario, setCurrentAnchoredScenario] = useState<AnchoredScenario | null>(
    () => readAnchoredScenarioFromStorage()
  );
  const [restoredProgression, setRestoredProgression] = useState<{
    response: GeminiExerciseResponse | null;
    anchored: AnchoredScenario | null;
    restoreKey: number;
  } | null>(null);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [newProjectModalOpen, setNewProjectModalOpen] = useState(false);
  const [isMissionsTourOpen, setIsMissionsTourOpen] = useState<boolean>(() =>
    shouldAutoOpenOnboardingMissions()
  );
  const [tourSamplePrompt, setTourSamplePrompt] = useState<{ text: string; seq: number } | null>(
    null
  );
  const [lastAiResult, setLastAiResult] = useState<GeminiExerciseResponse | null>(null);
  const [activeModality, setActiveModality] = useState<
    'Fútbol 11' | 'Fútbol 9' | 'Fútbol 7' | 'Fútbol 5'
  >(() =>
    boardState.pitchMode === 'f9' || boardState.pitchMode === 'f9_carriles'
      ? 'Fútbol 9'
      : 'Fútbol 11'
  );
  const [projectResetKey, setProjectResetKey] = useState(0);

  // Misc UI Feedback
  const [toast, setToast] = useState<ToastPayload | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [externalDrag, setExternalDrag] = useState<ExternalDragPayload | null>(null);
  const [isExportingVideo, setIsExportingVideo] = useState(false);
  const [isExportingPptx, setIsExportingPptx] = useState(false);
  const [isCapturingClean, setIsCapturingClean] = useState(false);
  const [videoExportProgress, setVideoExportProgress] = useState(0);

  const playerPhotos = useMemo(() => buildPlayerPhotoMap(squad), [squad]);

  const videoAbortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const undoStackRef = useRef<WorkspaceUndoEntry[]>([]);
  const boardContainerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const pitch3DRef = useRef<Pitch3DViewHandle>(null);

  const showToast = useCallback(
    (msg: string, options?: { canUndo?: boolean; durationMs?: number }) => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      const nextToast: ToastPayload = {
        message: msg,
        canUndo: options?.canUndo,
      };
      setToast(nextToast);
      toastTimerRef.current = window.setTimeout(() => {
        setToast((prev) => (prev === nextToast ? null : prev));
        toastTimerRef.current = null;
      }, options?.durationMs ?? (options?.canUndo ? 5000 : 2800));
    },
    []
  );

  const clearSelectionOnPlaybackStart = useCallback(() => {
    setSelectedItem(null);
    setPlacementEquipment(null);
  }, []);

  const frameDurationsMs = useMemo(
    () => boardState.frames.map((f) => f.durationMs),
    [boardState.frames]
  );

  const zigzagStepFlags = useMemo(
    () =>
      boardState.frames.map((f) =>
        f.flechas.some((a) => a.tipo === 'zigzag' || a.tipo === 'curva_flecha')
      ),
    [boardState.frames]
  );

  const {
    isPlaying,
    speed,
    displayFrameIndex,
    transitionMs,
    activeZigzagTransition,
    setSpeed,
    togglePlay: handleTogglePlay,
    stopPlayback,
    setExternalPreviewFrameIndex,
  } = useBoardPlayback(
    boardState.frames.length,
    boardState.activeFrameIndex,
    clearSelectionOnPlaybackStart,
    frameDurationsMs,
    zigzagStepFlags
  );

  // Debounced auto-save to localStorage & active TrainerProfile sync
  useEffect(() => {
    if (isPlaying || isExportingVideo) return;
    const timer = window.setTimeout(() => {
      const clean = sanitizeBoardState(boardState);
      saveBoardState(clean);
      setProfiles((prev) => {
        const current = prev.find((p) => p.id === activeProfileId);
        if (!current) return prev;
        return upsertTrainerProfile(prev, {
          ...current,
          teamAppearance: clean.teamAppearance,
          boardState: clean,
          squad,
          customSystems,
          library,
          preferences: {
            ...current.preferences,
            smartPassingEnabled,
          },
        });
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    boardState,
    squad,
    customSystems,
    library,
    smartPassingEnabled,
    activeProfileId,
    isPlaying,
    isExportingVideo,
  ]);

  const handleUpdateSquad = useCallback(
    (nextSquad: SquadPlayer[]): boolean => {
      const res = saveSquad(nextSquad);
      if (!res.ok && res.quotaExceeded) {
        showToast(
          'Almacenamiento lleno (QuotaExceededError): quita o reemplaza fotos antiguas para guardar.'
        );
        return false;
      }
      setSquad(nextSquad);
      const squadMap = new Map(nextSquad.map((s) => [s.id, s]));
      setBoardState((prev) => ({
        ...prev,
        frames: prev.frames.map((frame) => ({
          ...frame,
          jugadores: frame.jugadores.map((p) => {
            const match = squadMap.get(p.id);
            if (!match) return p;
            return {
              ...p,
              dorsal: match.dorsal,
              nombre: match.nombre,
              posicion: match.posicion,
            };
          }),
        })),
      }));
      return true;
    },
    [showToast]
  );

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
    boardState.frames[displayFrameIndex] || boardState.frames[0];
  const prevFrame =
    displayFrameIndex > 0 ? boardState.frames[displayFrameIndex - 1] : undefined;
  const nextFrame =
    displayFrameIndex < boardState.frames.length - 1
      ? boardState.frames[displayFrameIndex + 1]
      : undefined;
  const isFinalFrame = displayFrameIndex >= boardState.frames.length - 1;
  const isLoopWrapReset = isPlaying && displayFrameIndex === 0;

  // Ensure any external scenario/board swap cleanly stops stale playback without touching drag/flip state
  const firstFrameSignature = boardState.frames[0]?.id ?? '';
  const prevFirstFrameSignatureRef = useRef<string>(firstFrameSignature);
  useEffect(() => {
    if (prevFirstFrameSignatureRef.current !== firstFrameSignature) {
      prevFirstFrameSignatureRef.current = firstFrameSignature;
      if (isPlaying) {
        stopPlayback();
      }
    }
  }, [firstFrameSignature, isPlaying, stopPlayback]);
  const liveZigzagSample = useMemo(() => {
    if (!isPlaying || !activeZigzagTransition) return null;
    const fromF = boardState.frames[activeZigzagTransition.fromIdx];
    const toF = boardState.frames[activeZigzagTransition.toIdx];
    if (!fromF || !toF) return null;
    return resolveInterpolatedSample(
      fromF,
      toF,
      activeZigzagTransition.tRaw,
      displayFrameIndex,
      smartPassingEnabled
    );
  }, [isPlaying, activeZigzagTransition, boardState.frames, displayFrameIndex, smartPassingEnabled]);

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

  // Place or move a squad player onto the pitch (strictly isolated from ball positions)
  const placeSquadPlayerAt = useCallback(
    (player: SquadPlayer, x: number, y: number) => {
      let rejectedReason: string | undefined;
      setBoardState((prev) => {
        const res = placeSquadPlayerInState(prev, player, x, y);
        rejectedReason = res.rejectedReason;
        return res.nextState;
      });
      if (rejectedReason) {
        showToast(rejectedReason);
      }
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

  const handleToggleJokerOnPitch = useCallback(
    (index: number, color: JokerColorOption) => {
      const jokerId = `neutral-c${index}`;
      const sigla = `C${index}`;
      const isMatchingJoker = (p: PitchPlayer) =>
        p.equipo === 'neutral' &&
        (p.id === jokerId || p.sigla === sigla || p.dorsal === index);

      const existsInCurrent = currentFrame.jugadores.some(isMatchingJoker);
      if (existsInCurrent) {
        setBoardState((prev) => ({
          ...prev,
          frames: prev.frames.map((f) => ({
            ...f,
            jugadores: f.jugadores.filter((p) => !isMatchingJoker(p)),
          })),
        }));
        return;
      }

      // Staggered spawn around the central axis so C1..C8 never stack on top of each other
      const col = (index - 1) % 4;
      const row = Math.floor((index - 1) / 4);
      const spawnX = clampNormX(38 + col * 8);
      const spawnY = clampNormY(row === 0 ? 42 : 58);

      const newJoker: PitchPlayer = {
        id: jokerId,
        dorsal: index,
        sigla,
        nombre: `Comodín ${index}`,
        equipo: 'neutral',
        customColor: color.fill,
        customTextColor: color.text,
        x: spawnX,
        y: spawnY,
      };

      setBoardState((prev) => ({
        ...prev,
        frames: prev.frames.map((f) =>
          f.jugadores.some(isMatchingJoker)
            ? f
            : { ...f, jugadores: [...f.jugadores, { ...newJoker }] }
        ),
      }));
    },
    [currentFrame.jugadores, setBoardState]
  );

  const handleClearJokersFromPitch = useCallback(() => {
    setBoardState((prev) => ({
      ...prev,
      frames: prev.frames.map((f) => ({
        ...f,
        jugadores: f.jugadores.filter((p) => p.equipo !== 'neutral'),
      })),
    }));
    showToast('Comodines quitados de la cancha');
  }, [setBoardState, showToast]);

  const handleRecolorJokersOnPitch = useCallback(
    (indices: number[], color: JokerColorOption) => {
      const targetAll = indices.length === 0;
      const targetSet = new Set(indices);
      setBoardState((prev) => ({
        ...prev,
        frames: prev.frames.map((f) => ({
          ...f,
          jugadores: f.jugadores.map((p) => {
            if (p.equipo !== 'neutral') return p;
            const matches =
              targetAll ||
              targetSet.has(p.dorsal) ||
              indices.some((idx) => p.sigla === `C${idx}` || p.id === `neutral-c${idx}`);
            if (!matches) return p;
            return {
              ...p,
              customColor: color.fill,
              customTextColor: color.text,
            };
          }),
        })),
      }));
    },
    [setBoardState]
  );

  const handleLoadBoardSnapshot = useCallback(
    (snapshot: BoardState, label?: string, customToast?: string) => {
      stopPlayback();
      setSelectedItem(null);
      const clean = sanitizeBoardState(JSON.parse(JSON.stringify(snapshot)) as BoardState);
      setBoardState({
        ...clean,
        boardMode: clean.frames.length >= 2 ? 'animation' : clean.boardMode,
        activeFrameIndex: 0,
      });
      if (customToast) {
        showToast(customToast);
      } else if (label) {
        showToast(`Patrón "${label}" cargado en la pizarra`);
      }
    },
    [stopPlayback, setBoardState, showToast]
  );

  const addEquipmentAt = useCallback(
    (eqType: EquipmentType, x: number, y: number) => {
      const safeX = clampNormX(x);
      const safeY = clampNormY(y);
      if (eqType === 'pelota') {
        updateActiveFrame((f) => ({
          ...f,
          pelotas: [
            ...f.pelotas,
            {
              id: `ball-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              x: safeX,
              y: safeY,
            },
          ],
        }));
      } else {
        const defaultColors: Record<Exclude<EquipmentType, 'pelota'>, string> = {
          cono: '#f97316',
          plato: '#facc15',
          valla: '#38bdf8',
          escalera: '#facc15',
          arco: '#ffffff',
          estaca: '#facc15',
        };
        setBoardState((prev) => ({
          ...prev,
          equipment: [
            ...prev.equipment,
            {
              id: `eq-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              tipo: eqType,
              x: safeX,
              y: safeY,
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
      if (
        externalDrag.pointerId !== undefined &&
        e.pointerId !== externalDrag.pointerId
      ) {
        return;
      }
      setExternalDrag((prev) => (prev ? { ...prev, x: e.clientX, y: e.clientY } : null));
    };

    const handleUp = (e: PointerEvent) => {
      if (
        externalDrag.pointerId !== undefined &&
        e.pointerId !== externalDrag.pointerId
      ) {
        return;
      }
      const svg = svgRef.current;
      if (svg && isClientInsideSvgPitch(svg, e.clientX, e.clientY)) {
        const coords = clientToNormCoords(svg, e.clientX, e.clientY);
        if (externalDrag.kind === 'player') {
          placeSquadPlayerAt(externalDrag.player, coords.x, coords.y);
        } else {
          addEquipmentAt(externalDrag.eqType, coords.x, coords.y);
        }
      }
      externalDrag.releaseCapture?.();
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

  // Stabilized callbacks for memoized children (strict entity isolation)
  const handleMovePlayer = useCallback((id: string, x: number, y: number) => {
    setBoardState((prev) => movePlayerInState(prev, id, x, y));
  }, []);

  const handleMoveBall = useCallback((id: string, x: number, y: number) => {
    setBoardState((prev) => moveBallInState(prev, id, x, y));
  }, []);

  const handleMoveEquipment = useCallback((id: string, x: number, y: number) => {
    setBoardState((prev) => moveEquipmentInState(prev, id, x, y));
  }, []);

  const pushUndoEntry = useCallback((entry: WorkspaceUndoEntry) => {
    const next = [...undoStackRef.current, entry];
    undoStackRef.current = next.length > 40 ? next.slice(next.length - 40) : next;
  }, []);

  const handleAddArrow = useCallback(
    (arrow: Omit<AnimationFrame['flechas'][number], 'id'>) => {
      pushUndoEntry({ kind: 'drawing' });
      let feedbackMsg: string | null = null;
      setBoardState((prev) => {
        const res = applySmartArrowToBoardState(prev, arrow);
        if (res.linkedTarget === 'player' && res.targetStepNumber) {
          feedbackMsg = `Trayectoria vinculada automáticamente al Paso ${res.targetStepNumber}`;
        } else if (res.linkedTarget === 'ball' && res.targetStepNumber) {
          feedbackMsg = `Pase vinculado al balón en Paso ${res.targetStepNumber}`;
        }
        return res.nextState;
      });
      if (feedbackMsg) {
        showToast(feedbackMsg);
      }
    },
    [pushUndoEntry, showToast]
  );

  const handleAddZone = useCallback(
    (zone: Omit<AnimationFrame['zonas'][number], 'id'>) => {
      pushUndoEntry({ kind: 'drawing' });
      setBoardState((prev) => addValidatedZoneToState(prev, zone));
    },
    [pushUndoEntry]
  );

  const handleUpdateZone = useCallback((zone: PitchZone) => {
    setBoardState((prev) => updateZoneInState(prev, zone));
  }, []);

  const handleUpdateArrow = useCallback((arrow: PitchArrow) => {
    setBoardState((prev) => updateArrowInState(prev, arrow));
  }, []);

  const handleAddText = useCallback(
    (textDraft: Omit<PitchTextAnnotation, 'id'>) => {
      pushUndoEntry({ kind: 'drawing' });
      setBoardState((prev) => addTextAnnotationToState(prev, textDraft));
    },
    [pushUndoEntry]
  );

  const handleMoveText = useCallback((id: string, x: number, y: number) => {
    setBoardState((prev) => moveTextAnnotationInState(prev, id, x, y));
  }, []);

  const handleDeleteText = useCallback((id: string) => {
    setBoardState((prev) => deleteTextAnnotationInState(prev, id));
    setSelectedItem((prev) => (prev?.id === id ? null : prev));
  }, []);

  const handleDeleteArrow = useCallback(
    (id: string) => {
      updateActiveFrame((f) => ({
        ...f,
        flechas: f.flechas.filter((a) => a.id !== id),
      }));
      setSelectedItem((prev) => (prev?.id === id ? null : prev));
    },
    [updateActiveFrame]
  );

  const handleDeleteZone = useCallback(
    (id: string) => {
      updateActiveFrame((f) => ({
        ...f,
        zonas: f.zonas.filter((z) => z.id !== id),
      }));
      setSelectedItem((prev) => (prev?.id === id ? null : prev));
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
    const top = undoStackRef.current.pop();
    if (top && top.kind === 'restore-team') {
      stopPlayback();
      setBoardState((prev) => restoreTeamToBoardState(prev, top.frameId, top.players));
      showToast(`Equipo ${top.team} restaurado en cancha`);
      return;
    }

    updateActiveFrame((f) => {
      if (f.textos && f.textos.length > 0) {
        return { ...f, textos: f.textos.slice(0, -1) };
      }
      if (f.flechas.length > 0) {
        return { ...f, flechas: f.flechas.slice(0, -1) };
      }
      if (f.zonas.length > 0) {
        return { ...f, zonas: f.zonas.slice(0, -1) };
      }
      return f;
    });
  }, [stopPlayback, showToast, updateActiveFrame]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target?.isContentEditable
        ) {
          return;
        }
        e.preventDefault();
        handleUndoDrawing();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndoDrawing]);

  const handleClearDrawings = useCallback(() => {
    undoStackRef.current = undoStackRef.current.filter((e) => e.kind !== 'drawing');
    updateActiveFrame((f) => ({ ...f, flechas: [], zonas: [], textos: [] }));
  }, [updateActiveFrame]);

  const handleToggleShowPlayerNames = useCallback(() => {
    const nextVisible = !Boolean(boardState.showPlayerNames);
    setBoardState((prev) => toggleShowPlayerNamesInState(prev, nextVisible));
    showToast(
      nextVisible
        ? 'Nombres de jugadores visibles en cancha'
        : 'Nombres de jugadores ocultos (solo dorsal)'
    );
  }, [boardState.showPlayerNames, showToast]);

  const handleRemoveTeamFromPitch = useCallback(
    (team: TeamId) => {
      stopPlayback();
      const preview = removeTeamFromBoardState(boardState, team);
      if (preview.removedPlayers.length === 0) {
        showToast(`No hay fichas del Equipo ${team} en cancha`);
        return;
      }

      const removedIds = new Set(preview.removedPlayers.map((p) => p.id));
      setSelectedItem((prev) =>
        prev?.kind === 'player' && removedIds.has(prev.id) ? null : prev
      );
      pushUndoEntry({
        kind: 'restore-team',
        frameId: preview.frameId,
        team,
        players: preview.removedPlayers,
      });
      setBoardState((prev) => removeTeamFromBoardState(prev, team).nextState);
      showToast(`Equipo ${team} retirado de la cancha`, {
        canUndo: true,
        durationMs: 5000,
      });
    },
    [boardState, pushUndoEntry, showToast, stopPlayback]
  );

  const handleSelectTool = useCallback((t: ToolMode) => {
    setPlacementEquipment(null);
    setToolMode(t);
    if (t !== 'mover') setSelectedItem(null);
  }, []);

  const handleSelectEquipmentForPlacement = useCallback(
    (eqType: EquipmentType) => {
      setSelectedItem(null);
      setToolMode('mover');
      if (viewMode === '3d') {
        addEquipmentAt(eqType, 50, 50);
        showToast('Material agregado al centro del campo 3D');
        return;
      }
      setPlacementEquipment(eqType);
    },
    [viewMode, addEquipmentAt, showToast]
  );

  const handlePlaceEquipmentOnPitch = useCallback(
    (eqType: EquipmentType, x: number, y: number) => {
      addEquipmentAt(eqType, x, y);
      setPlacementEquipment(null);
    },
    [addEquipmentAt]
  );

  const handleTapEquipment = useCallback(
    (eqType: EquipmentType) => {
      setPlacementEquipment(null);
      addEquipmentAt(eqType, 50, 50);
    },
    [addEquipmentAt]
  );

  const handleStartDragPlayer = useCallback(
    (
      player: SquadPlayer,
      x: number,
      y: number,
      pointerId?: number,
      releaseCapture?: () => void
    ) => {
      setExternalDrag({ kind: 'player', player, x, y, pointerId, releaseCapture });
    },
    []
  );

  const handleOpenSquadModal = useCallback(() => setSquadModalOpen(true), []);
  const handleOpenFormationsModal = useCallback(() => setFormationsModalOpen(true), []);
  const handleOpenSettingsModal = useCallback(() => setSettingsModalOpen(true), []);
  const handleOpenAiPanel = useCallback(() => {
    setHasMountedAiPanel(true);
    setIsAiOpen(true);
  }, []);
  const handleCloseAiPanel = useCallback(() => setIsAiOpen(false), []);
  const handleToggleAiPanel = useCallback(() => {
    setIsAiOpen((prev) => {
      const next = !prev;
      if (next) setHasMountedAiPanel(true);
      return next;
    });
  }, []);
  const handleTogglePitchFlip = useCallback(() => {
    stopPlayback();
    setBoardState((prev) => flipBoardState180(prev));
  }, [stopPlayback]);

  const handleToggleThirdsZones = useCallback(() => {
    stopPlayback();
    setBoardState((prev) => ({
      ...prev,
      showThirdsZones: !prev.showThirdsZones,
    }));
  }, [stopPlayback]);

  // Timeline & Work Mode Handlers (Directives 5 & 6)
  const boardWorkMode: BoardWorkMode =
    boardState.boardMode === 'static' ? 'static' : 'animation';

  const handleSetBoardWorkMode = useCallback(
    (targetMode: BoardWorkMode) => {
      stopPlayback();
      setSelectedItem(null);
      setBoardState((prev) => setBoardWorkModeInState(prev, targetMode));
      if (targetMode === 'animation') {
        showToast('Modo Animación activo: disposición fijada como Marco Inicial (Paso 1).');
      } else {
        showToast('Modo Pizarra Estática: edición libre sin progresión temporal.');
      }
    },
    [stopPlayback, showToast]
  );

  const handleRecordFrame = useCallback(() => {
    stopPlayback();
    setBoardState((prev) => cloneActiveFrameInState(prev, smartPassingEnabled));
    showToast(
      smartPassingEnabled
        ? 'Nuevo fotograma grabado (Smart Passing aplicado a pases).'
        : 'Nuevo fotograma grabado. Mueve las fichas para el siguiente paso.'
    );
  }, [stopPlayback, smartPassingEnabled, showToast]);

  const handleDeleteFrame = useCallback(() => {
    stopPlayback();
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
  }, [stopPlayback]);

  const handlePrevFrame = useCallback(() => {
    stopPlayback();
    setBoardState((prev) => ({
      ...prev,
      activeFrameIndex: Math.max(0, prev.activeFrameIndex - 1),
    }));
  }, [stopPlayback]);

  const handleNextFrame = useCallback(() => {
    stopPlayback();
    setBoardState((prev) => ({
      ...prev,
      activeFrameIndex: Math.min(prev.frames.length - 1, prev.activeFrameIndex + 1),
    }));
  }, [stopPlayback]);

  const handleSelectFrame = useCallback(
    (idx: number) => {
      stopPlayback();
      setBoardState((prev) => ({ ...prev, activeFrameIndex: idx }));
    },
    [stopPlayback]
  );

  // Apply Tactical System
  const handleApplySystem = (system: TacticalSystem, team: TeamId) => {
    stopPlayback();
    const placed = applySystemToTeam(
      system,
      team,
      squad,
      boardState.pitchMode,
      Boolean(boardState.isPitchFlipped),
      system.numberingStyle ?? 'ARG'
    );
    setBoardState((prev) => applyTeamFormationInState(prev, team, placed));
    showToast(`Sistema ${system.esquema} aplicado a Equipo ${team}`);
  };

  // Export PNG (supports both 2D SVG via html-to-image and 3D WebGL canvas)
  const handleExportPng = async () => {
    if (!canUseFeature('png')) {
      openUpgradeModal('png');
      return;
    }

    if (viewMode === '3d') {
      const glCanvas = pitch3DRef.current?.getCanvas();
      if (!glCanvas) {
        showToast('El lienzo 3D no está listo para exportar');
        return;
      }
      try {
        stopPlayback();
        const dataUrl = glCanvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.download = `pizarra-tactica-3d-${new Date().toISOString().slice(0, 10)}.png`;
        link.href = dataUrl;
        link.click();
        await consumeFeature('png');
        showToast('Imagen 3D PNG exportada en alta resolución');
      } catch {
        showToast('No se pudo exportar la imagen 3D');
      }
      return;
    }

    if (!boardContainerRef.current) return;
    const container = boardContainerRef.current;
    try {
      const { exportBoardToPng, withPreExportSanitization } = await import(
        './utils/exportBoard'
      );
      await withPreExportSanitization(
        boardState,
        {
          onCommitSanitizedState: (clean) => setBoardState(clean),
          onPrepareCleanCanvas: () => {
            stopPlayback();
            setSelectedItem(null);
            setExternalDrag(null);
            setIsCapturingClean(true);
          },
          onRestoreCanvas: () => setIsCapturingClean(false),
        },
        () => exportBoardToPng(container)
      );
      await consumeFeature('png');
      showToast('Imagen PNG exportada en alta resolución');
    } catch {
      showToast('No se pudo exportar la imagen');
    }
  };

  // Export Animated Video via MediaRecorder (2D Canvas 1:1 or live 3D WebGL parity)
  const handleExportVideo = async () => {
    if (isExportingVideo) {
      videoAbortRef.current?.abort();
      return;
    }

    if (!canUseFeature('mp4')) {
      openUpgradeModal('mp4');
      return;
    }

    stopPlayback();
    setSelectedItem(null);
    const controller = new AbortController();
    videoAbortRef.current = controller;
    setIsExportingVideo(true);
    setVideoExportProgress(0);

    try {
      const cleanBoard = sanitizeBoardState({
        ...boardState,
        frames: boardState.frames.map((frame, idx) => ({
          ...frame,
          paso: idx + 1,
        })),
      });
      if (cleanBoard.frames.length === 0) {
        throw new Error('No hay fotogramas activos en la línea de tiempo para exportar.');
      }
      const totalExportSteps = cleanBoard.frames.length;
      const exportCallbacks = {
        onFrameIndexSync: (idx: number) => {
          setExternalPreviewFrameIndex(idx);
        },
        onProgress: (pct: number) => {
          setVideoExportProgress(pct);
        },
      };

      const { exportBoardAnimation3DToVideo, exportBoardAnimationToVideo } = await import(
        './utils/exportVideo'
      );
      const { extension } =
        viewMode === '3d' && pitch3DRef.current
          ? await exportBoardAnimation3DToVideo(
              cleanBoard,
              speed,
              pitch3DRef.current,
              exportCallbacks,
              controller.signal,
              smartPassingEnabled
            )
          : await exportBoardAnimationToVideo(
              cleanBoard,
              speed,
              exportCallbacks,
              controller.signal,
              playerPhotos
            );

      await consumeFeature('mp4');
      showToast(
        viewMode === '3d'
          ? `Video 3D ${extension.toUpperCase()} exportado (${totalExportSteps} ${
              totalExportSteps === 1 ? 'paso' : 'pasos'
            })`
          : `Video 2D ${extension.toUpperCase()} exportado (${totalExportSteps} ${
              totalExportSteps === 1 ? 'paso' : 'pasos'
            } · 60 FPS)`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al exportar video';
      showToast(msg);
    } finally {
      videoAbortRef.current = null;
      setExternalPreviewFrameIndex(null);
      setIsExportingVideo(false);
      setVideoExportProgress(0);
    }
  };

  // Export PowerPoint / Google Slides (.pptx) via lazy-loaded pptxgenjs
  const handleExportPptx = async () => {
    if (isExportingPptx || isExportingVideo) return;
    if (!canUseFeature('ppt')) {
      openUpgradeModal('ppt');
      return;
    }

    stopPlayback();
    setSelectedItem(null);
    setIsExportingPptx(true);
    try {
      const { exportBoardToPptx } = await import('./utils/exportPptx');
      const { slideCount, mode } = await exportBoardToPptx({
        boardState,
        playerPhotos,
        lastAiResult,
      });
      await consumeFeature('ppt');
      showToast(
        mode === 'animation'
          ? `Presentación .pptx exportada (${slideCount} diapositivas)`
          : 'Presentación .pptx exportada (16:9)'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo exportar la presentación .pptx'
      );
    } finally {
      setIsExportingPptx(false);
    }
  };

  // Capture Board for Gemini wrapped in Synchronous Pre-Export Sanitization Interceptor (Directive 2)
  const handleCaptureBoardForAi = useCallback(async () => {
    if (!boardContainerRef.current) {
      throw new Error('No se encontró el lienzo de la pizarra.');
    }
    const container = boardContainerRef.current;
    const { captureBoardForGemini, withPreExportSanitization } = await import(
      './utils/exportBoard'
    );
    return withPreExportSanitization(
      boardState,
      {
        onCommitSanitizedState: (clean) => setBoardState(clean),
        onPrepareCleanCanvas: () => {
          stopPlayback();
          setSelectedItem(null);
          setExternalDrag(null);
          setIsCapturingClean(true);
        },
        onRestoreCanvas: () => setIsCapturingClean(false),
      },
      () => captureBoardForGemini(container)
    );
  }, [boardState, stopPlayback]);

  const handleEnterVariantEditMode = useCallback(() => {
    stopPlayback();
    setToolMode('mover');
  }, [stopPlayback]);

  // Direct Voice Token Synthesis to Board (Directive 7)
  const handleApplyVoiceTactics = useCallback(
    (parsed: ParsedVoiceTactics) => {
      stopPlayback();
      setSelectedItem(null);
      setBoardState((prev) => synthesizeBoardFromVoiceTokens(parsed, prev));
      showToast(
        parsed.isIncrementalEdit
          ? 'Edición incremental aplicada manteniendo la base del lienzo'
          : `Pizarra poblada por voz: ${parsed.cantidadJugadoresLabel} (${parsed.modalidadLabel})`
      );
    },
    [stopPlayback, showToast]
  );

  // Deterministic Total Reset (Directive 8)
  const handleTotalDeterministicReset = useCallback(() => {
    stopPlayback();
    undoStackRef.current = [];
    setSelectedItem(null);
    setExternalDrag(null);
    setToolMode('mover');
    setProjectResetKey((k) => k + 1);
    setBoardState((prev) => {
      if (prev.pitchMode === 'f9' || prev.pitchMode === 'f9_carriles') {
        setActiveModality('Fútbol 9');
      } else if (prev.pitchMode === 'f11' || prev.pitchMode === 'f11_carriles') {
        setActiveModality('Fútbol 11');
      }
      const pristine = createPristineBoardState(
        prev.teamAppearance,
        prev.pitchMode,
        prev.boardMode === 'static' ? 'static' : 'animation'
      );
      saveBoardState(pristine);
      return pristine;
    });
    showToast('Reset Total ejecutado: lienzo limpio sin trazos residuales.');
  }, [stopPlayback, showToast]);

  // Trainer Profile Switching & Creation (Directive 11)
  const handleSwitchProfile = useCallback(
    (profileId: string) => {
      const target = profiles.find((p) => p.id === profileId);
      if (!target) return;
      stopPlayback();
      setSelectedItem(null);
      setActiveProfileId(target.id);
      localProfilePersistenceAdapter.setActiveProfileId(target.id);
      setSquad(target.squad);
      saveSquad(target.squad);
      setCustomSystems(target.customSystems);
      setLibrary(target.library);
      setBoardState(sanitizeBoardState(target.boardState));
      setSmartPassingEnabled(target.preferences.smartPassingEnabled);
      showToast(`Perfil "${target.nombre}" cargado`);
    },
    [profiles, stopPlayback, showToast]
  );

  const handleCreateProfile = useCallback(
    (nombre: string, rol: string, club: string) => {
      const created = createDefaultTrainerProfile({ nombre, rol, club });
      setProfiles((prev) => upsertTrainerProfile(prev, created));
      stopPlayback();
      setSelectedItem(null);
      setActiveProfileId(created.id);
      localProfilePersistenceAdapter.setActiveProfileId(created.id);
      setSquad(created.squad);
      saveSquad(created.squad);
      setCustomSystems(created.customSystems);
      setLibrary(created.library);
      setBoardState(created.boardState);
      setSmartPassingEnabled(created.preferences.smartPassingEnabled);
      showToast(`Perfil "${nombre}" creado y activado`);
    },
    [stopPlayback, showToast]
  );

  const handleUpdateProfileContext = useCallback(
    (aiContextualMemory: string) => {
      setProfiles((prev) => {
        const current = prev.find((p) => p.id === activeProfileId);
        if (!current) return prev;
        return upsertTrainerProfile(prev, {
          ...current,
          preferences: {
            ...current.preferences,
            aiContextualMemory,
          },
        });
      });
    },
    [activeProfileId]
  );

  // Load AI Scenario onto the Board with exact surface projection & deep isolation
  const handleLoadScenario = useCallback(
    (scenario: GeminiScenario) => {
      if (!Array.isArray(scenario.fotogramas) || scenario.fotogramas.length === 0) {
        return;
      }
      stopPlayback();
      setSelectedItem(null);
      const isolatedScenario = JSON.parse(JSON.stringify(scenario)) as GeminiScenario;
      setBoardState((prev) => {
        const nextBoard = compileAiScenarioToBoardState(isolatedScenario, {
          activePitchMode: prev.pitchMode,
          isPitchFlipped: Boolean(prev.isPitchFlipped),
          showThirdsZones: Boolean(prev.showThirdsZones),
          showPlayerNames: Boolean(prev.showPlayerNames),
          tacticalPrompt: isolatedScenario.tacticalPrompt,
          teamAppearance: prev.teamAppearance,
        });
        const cleanNext = sanitizeBoardState(
          JSON.parse(JSON.stringify(nextBoard)) as BoardState
        );
        return {
          ...cleanNext,
          boardMode: cleanNext.frames.length >= 2 ? 'animation' : 'static',
          activeFrameIndex: 0,
        };
      });
      showToast(`Escenario "${scenario.nombre}" cargado en la pizarra`);
    },
    [stopPlayback, showToast]
  );

  // Save AI scenario to Library
  const handleSaveAiToLibrary = useCallback(
    async (response: GeminiExerciseResponse, scenario: GeminiScenario): Promise<boolean> => {
      const allowed = await consumeFeature('saved');
      if (!allowed) return false;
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
      return true;
    },
    [consumeFeature]
  );

  const buildProgressionFieldsForSave = () => {
    const anchored = currentAnchoredScenario || readAnchoredScenarioFromStorage();
    const stackedVariants =
      lastAiResult && lastAiResult.escenarios.length > 1
        ? (JSON.parse(JSON.stringify(lastAiResult.escenarios.slice(1))) as GeminiScenario[])
        : undefined;
    const progressionResp =
      lastAiResult && lastAiResult.escenarios.length > 1
        ? (JSON.parse(JSON.stringify(lastAiResult)) as GeminiExerciseResponse)
        : undefined;
    return {
      ...(anchored
        ? { anchoredBase: JSON.parse(JSON.stringify(anchored)) as AnchoredScenario }
        : {}),
      ...(stackedVariants && stackedVariants.length > 0 ? { variantes: stackedVariants } : {}),
      ...(progressionResp ? { aiProgressionResponse: progressionResp } : {}),
    };
  };

  // Save current manual board (plus any anchored base & stacked variants) to Library
  const handleSaveManualToLibrary = async (
    titulo: string,
    objetivo: string
  ): Promise<boolean> => {
    const allowed = await consumeFeature('saved');
    if (!allowed) return false;
    const cleanSnapshot = sanitizeBoardState(
      JSON.parse(JSON.stringify(boardState)) as BoardState
    );
    const progressionFields = buildProgressionFieldsForSave();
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
      boardSnapshot: cleanSnapshot,
      ...progressionFields,
    };
    setLibrary((prev) => [newItem, ...prev]);
    showToast(`"${titulo}" guardado en Biblioteca`);
    return true;
  };

  // Overwrite an existing saved exercise in-place with the current board + progression (no duplicates)
  const handleOverwriteLibraryExercise = (id: string) => {
    const cleanSnapshot = sanitizeBoardState(
      JSON.parse(JSON.stringify(boardState)) as BoardState
    );
    const today = new Date().toISOString().slice(0, 10);
    const progressionFields = buildProgressionFieldsForSave();
    setLibrary((prev) =>
      prev.map((ex) =>
        ex.id === id
          ? {
              ...ex,
              fechaCreacion: today,
              modalidad: boardState.pitchMode,
              boardSnapshot: cleanSnapshot,
              escenario: undefined,
              ...progressionFields,
            }
          : ex
      )
    );
    showToast('Ejercicio actualizado');
  };

  // Load saved exercise (and full Base + Variants progression if present) from Library
  const handleLoadExerciseFromLibrary = (ex: SavedExercise) => {
    if (ex.boardSnapshot) {
      stopPlayback();
      setSelectedItem(null);
      const clean = sanitizeBoardState(ex.boardSnapshot);
      setBoardState({
        ...clean,
        boardMode: clean.frames.length >= 2 ? 'animation' : clean.boardMode,
        activeFrameIndex: 0,
      });
    } else if (ex.escenario) {
      handleLoadScenario(ex.escenario);
    }

    if (ex.anchoredBase || (ex.variantes && ex.variantes.length > 0) || ex.aiProgressionResponse) {
      const restoredAnchored = (ex.anchoredBase ?? null) as AnchoredScenario | null;
      if (restoredAnchored) {
        saveAnchoredScenarioToStorage(restoredAnchored);
        setCurrentAnchoredScenario(restoredAnchored);
      }
      const restoredResponse = ex.aiProgressionResponse ?? null;
      if (restoredResponse) {
        setLastAiResult(restoredResponse);
      }
      setRestoredProgression({
        response: restoredResponse,
        anchored: restoredAnchored,
        restoreKey: Date.now(),
      });
    }

    const variantSuffix =
      ex.variantes && ex.variantes.length > 0
        ? ` (Base + ${ex.variantes.length} ${ex.variantes.length === 1 ? 'variante' : 'variantes'})`
        : '';
    showToast(`"${ex.titulo}" cargado${variantSuffix}`);
  };

  // Selected Item Quick Actions (Rotate/Scale equipment, Ball Trajectory, Anchor Lock, Delete)
  const selectedEquipment =
    selectedItem?.kind === 'equipment'
      ? boardState.equipment.find((e) => e.id === selectedItem.id)
      : null;

  const selectedBall =
    selectedItem?.kind === 'ball'
      ? currentFrame.pelotas.find((b) => b.id === selectedItem.id) || null
      : null;

  const selectedZone =
    selectedItem?.kind === 'zone'
      ? currentFrame.zonas.find((z) => z.id === selectedItem.id) || null
      : null;

  const selectedEntityAnchored =
    selectedItem?.kind === 'player'
      ? Boolean(currentFrame.jugadores.find((p) => p.id === selectedItem.id)?.anchored)
      : selectedItem?.kind === 'ball'
        ? Boolean(currentFrame.pelotas.find((b) => b.id === selectedItem.id)?.anchored)
        : selectedItem?.kind === 'equipment'
          ? Boolean(selectedEquipment?.anchored)
          : selectedItem?.kind === 'text'
            ? Boolean((currentFrame.textos || []).find((t) => t.id === selectedItem.id)?.anchored)
            : false;

  const handleLockSession = useCallback(async () => {
    stopPlayback();
    setSelectedItem(null);
    await signOutUser();
  }, [stopPlayback, signOutUser]);

  return (
    <div className="h-[100dvh] w-screen bg-slate-950 text-slate-100 flex flex-col overflow-hidden">
          {/* TOP APP BAR — Shielded against tablet/desktop brand wrapping & left-edge clipping */}
          <header className="shrink-0 h-11 md:h-12 min-h-[44px] md:min-h-[48px] bg-slate-950 border-b border-slate-800 px-1.5 sm:px-3 md:px-4 flex items-center justify-between gap-1.5 sm:gap-2.5 z-30 overflow-hidden">
            {/* Brand (strictly non-shrinking & single-line) */}
            <div className="shrink-0 min-w-max flex items-center gap-1.5 sm:gap-2 whitespace-nowrap">
              <div className="w-7 h-7 md:w-8 md:h-8 rounded-lg bg-emerald-600/20 border border-emerald-500/50 flex items-center justify-center shrink-0">
                <img
                  src="/icon.svg"
                  alt="Logo de Pizarra Táctica IA"
                  width={24}
                  height={24}
                  fetchPriority="high"
                  decoding="async"
                  className="w-5 h-5 md:w-6 md:h-6"
                />
              </div>
              <div className="hidden md:block leading-tight whitespace-nowrap shrink-0">
                <h1 className="text-sm font-extrabold tracking-tight text-white whitespace-nowrap">
                  Pizarra Táctica IA
                </h1>
                <p className="text-[10px] text-slate-300 whitespace-nowrap">
                  Fútbol 11 & Fútbol 9
                </p>
              </div>
              {isOffline && (
                <span className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-950/70 border border-amber-600/60 text-amber-300 text-[10px] font-bold whitespace-nowrap">
                  <WifiOff className="w-3 h-3" /> Offline
                </span>
              )}
            </div>

            {/* Unified Field Selector Popover + Flip + 2D|3D + Static/Animation Work Mode Toggle */}
            <div className="flex-1 min-w-0 pl-0.5 sm:pl-2 flex items-center justify-start gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar py-0.5">
              <div data-tour-step="1" className="shrink-0">
                <FieldSelectorPopover
                  value={boardState.pitchMode}
                  isPitchFlipped={Boolean(boardState.isPitchFlipped)}
                  showThirdsZones={Boolean(boardState.showThirdsZones)}
                  onChange={(mode: PitchMode) => {
                    if (mode === 'f9' || mode === 'f9_carriles') {
                      setActiveModality('Fútbol 9');
                    } else if (mode === 'f11' || mode === 'f11_carriles') {
                      setActiveModality('Fútbol 11');
                    }
                    setBoardState((prev) => remapBoardStateForPitchModeChange(prev, mode));
                  }}
                  onTogglePitchFlip={handleTogglePitchFlip}
                  onToggleThirdsZones={handleToggleThirdsZones}
                />
              </div>

              {isHalfOrAreaMode(boardState.pitchMode) && (
                <button
                  type="button"
                  onClick={handleTogglePitchFlip}
                  aria-label={`Invertir campo horizontalmente. Arco actual a la ${
                    boardState.isPitchFlipped ? 'izquierda' : 'derecha'
                  }`}
                  aria-pressed={Boolean(boardState.isPitchFlipped)}
                  title={`Invertir campo (arco a la ${
                    boardState.isPitchFlipped ? 'izquierda' : 'derecha'
                  })`}
                  className={`shrink-0 whitespace-nowrap touch-manipulation min-w-[36px] min-h-[36px] px-2 md:px-2.5 py-1 md:py-1.5 rounded-xl border text-[11px] md:text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                    boardState.isPitchFlipped
                      ? 'bg-sky-700 hover:bg-sky-600 border-sky-400 text-white shadow'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
                  }`}
                >
                  <FlipHorizontal2 className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">Invertir campo</span>
                </button>
              )}

              <div data-tour-step="3" className="shrink-0 flex items-center gap-1.5 sm:gap-2">
                <div
                  className="shrink-0 flex items-center bg-slate-900 border border-slate-800 rounded-xl p-0.5 gap-0.5 whitespace-nowrap"
                  title="Alternar visualización 2D / 3D en tiempo real"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('2d')}
                    aria-label="Vista táctica 2D"
                    className={`shrink-0 whitespace-nowrap touch-manipulation min-h-[28px] md:min-h-[30px] px-2 py-1 rounded-lg text-[10px] md:text-[11px] font-extrabold transition-all ${
                      viewMode === '2d'
                        ? 'bg-emerald-700 text-white shadow'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    2D
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedItem(null);
                      setViewMode('3d');
                    }}
                    aria-label="Vista táctica 3D"
                    className={`shrink-0 whitespace-nowrap touch-manipulation min-h-[28px] md:min-h-[30px] px-2 py-1 rounded-lg text-[10px] md:text-[11px] font-extrabold flex items-center gap-1 transition-all ${
                      viewMode === '3d'
                        ? 'bg-indigo-700 text-white shadow'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Box className="w-3 h-3" />
                    <span>3D</span>
                  </button>
                </div>

                <div
                  className="shrink-0 flex md:hidden items-center bg-slate-900 border border-slate-800 rounded-xl p-0.5 gap-0.5 whitespace-nowrap"
                  title="Pizarra Estática vs Modo Animación"
                >
                  <button
                    type="button"
                    onClick={() => handleSetBoardWorkMode('static')}
                    aria-label="Modo Pizarra Estática"
                    className={`shrink-0 whitespace-nowrap touch-manipulation min-h-[28px] px-1.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-0.5 transition-all ${
                      boardWorkMode === 'static'
                        ? 'bg-sky-700 text-white shadow'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <PenTool className="w-3 h-3 shrink-0" />
                    <span>Estát.</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetBoardWorkMode('animation')}
                    aria-label="Modo Animación"
                    className={`shrink-0 whitespace-nowrap touch-manipulation min-h-[28px] px-1.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-0.5 transition-all ${
                      boardWorkMode === 'animation'
                        ? 'bg-emerald-700 text-white shadow'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Clapperboard className="w-3 h-3 shrink-0" />
                    <span>Anim.</span>
                  </button>
                </div>

                <div
                  className="shrink-0 hidden md:flex items-center bg-slate-900 border border-slate-800 rounded-xl p-0.5 gap-0.5 whitespace-nowrap"
                  title="Separación de Modos: Pizarra Estática (edición libre) vs Modo Animación (timeline)"
                >
                  <button
                    type="button"
                    onClick={() => handleSetBoardWorkMode('static')}
                    className={`shrink-0 whitespace-nowrap touch-manipulation px-2 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all ${
                      boardWorkMode === 'static'
                        ? 'bg-sky-700 text-white shadow'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <PenTool className="w-3.5 h-3.5" />
                    <span>Estática</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetBoardWorkMode('animation')}
                    className={`shrink-0 whitespace-nowrap touch-manipulation px-2 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all ${
                      boardWorkMode === 'animation'
                        ? 'bg-emerald-700 text-white shadow'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Clapperboard className="w-3.5 h-3.5" />
                    <span>Animación</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="shrink-0 flex items-center gap-1.5 sm:gap-2 whitespace-nowrap">
          <button
            type="button"
            onClick={() => setLibraryModalOpen(true)}
            aria-label="Abrir Biblioteca de Ejercicios"
            title="Biblioteca de Ejercicios"
            className="shrink-0 whitespace-nowrap touch-manipulation min-w-[36px] min-h-[36px] px-2 md:px-2.5 py-1 md:py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] md:text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <BookOpen className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="hidden lg:inline">Biblioteca</span>
          </button>

          <div data-tour-step="7" className="shrink-0">
            <ExportMenuPopover
              viewMode={viewMode}
              boardWorkMode={boardWorkMode}
              framesCount={boardState.frames.length}
              isExportingVideo={isExportingVideo}
              videoExportProgress={videoExportProgress}
              isExportingPptx={isExportingPptx}
              onExportPng={handleExportPng}
              onOpenPdfModal={() => setPdfModalOpen(true)}
              onExportVideo={handleExportVideo}
              onExportPptx={handleExportPptx}
            />
          </div>

          <button
            type="button"
            onClick={() => setIsMissionsTourOpen(true)}
            aria-label="Abrir Tour de las 7 Misiones"
            title="Tour Guiado de las 7 Misiones"
            className="shrink-0 whitespace-nowrap touch-manipulation min-w-[36px] min-h-[36px] px-2 md:px-2.5 py-1 md:py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] md:text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Compass className="w-4 h-4 text-sky-400 shrink-0" />
            <span className="hidden xl:inline">Misiones</span>
          </button>

          <button
            type="button"
            onClick={() => setNewProjectModalOpen(true)}
            disabled={isExportingVideo || isExportingPptx}
            aria-label="Crear Nuevo Proyecto y limpiar pizarra"
            title="Nuevo Proyecto: limpia jugadores, rivales, equipamiento, zonas, textos y fotogramas"
            className="shrink-0 whitespace-nowrap touch-manipulation min-w-[36px] min-h-[36px] px-2 md:px-2.5 py-1 md:py-1.5 rounded-xl bg-slate-900 hover:bg-red-950/70 disabled:opacity-50 border border-slate-700 hover:border-red-700/70 text-slate-200 hover:text-red-200 text-[11px] md:text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <FilePlus2 className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="hidden xl:inline">Nuevo Proyecto</span>
          </button>

          {account?.plan === 'pro' ? (
            <span
              title="Suscripción Plan Pro activa"
              className="shrink-0 whitespace-nowrap min-h-[36px] px-2 md:px-2.5 py-1 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[11px] font-black flex items-center justify-center gap-1"
            >
              <Crown className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">PRO</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => openUpgradeModal('ia')}
              aria-label="Ver Plan Pro y límites gratuitos"
              title="Plan Gratis — Actualizar a Pro"
              className="shrink-0 whitespace-nowrap touch-manipulation min-h-[36px] px-2 md:px-2.5 py-1 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/50 text-amber-200 text-[11px] font-extrabold flex items-center justify-center gap-1 transition-colors"
            >
              <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="hidden xl:inline">Plan Gratis</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenSettingsModal}
            aria-label="Ajustes, Cuenta y Perfil"
            title="Ajustes, Cuenta y Perfil"
            className="shrink-0 whitespace-nowrap touch-manipulation min-w-[36px] min-h-[36px] px-2 md:px-2.5 py-1 md:py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Settings className="w-4 h-4 text-slate-300" />
          </button>

          <button
            type="button"
            onClick={() => {
              void handleLockSession();
            }}
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            className="shrink-0 whitespace-nowrap touch-manipulation min-w-[36px] min-h-[36px] px-2 py-1 md:py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-amber-300 text-xs font-semibold flex items-center justify-center gap-1"
          >
            <LogOut className="w-4 h-4" />
          </button>

          <button
            type="button"
            data-tour-fallback="5"
            onClick={handleToggleAiPanel}
            aria-label="Abrir o cerrar Asistente Metodológico IA"
            title={
              !isAiOpen && aiSessionSummary.editingVariantName
                ? `Asistente IA (Editando: ${aiSessionSummary.editingVariantName})`
                : !isAiOpen && aiSessionSummary.hasSession
                  ? 'Asistente Metodológico IA (sesión activa)'
                  : 'Asistente Metodológico IA'
            }
            className={`relative shrink-0 whitespace-nowrap touch-manipulation min-w-[36px] min-h-[36px] px-2.5 md:px-3 py-1 md:py-1.5 rounded-xl text-[11px] md:text-xs font-bold flex items-center justify-center gap-1 md:gap-1.5 border transition-all ${
              isAiOpen
                ? 'bg-emerald-700 border-emerald-400 text-white shadow'
                : aiSessionSummary.editingVariantName
                  ? 'bg-indigo-700/35 hover:bg-indigo-700/50 border-indigo-400/80 text-indigo-100'
                  : 'bg-emerald-700/25 hover:bg-emerald-700/40 border-emerald-500/60 text-emerald-200'
            }`}
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Asistente IA</span>
            {!isAiOpen && aiSessionSummary.hasSession && (
              <span
                aria-hidden="true"
                className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full border border-slate-950 ${
                  aiSessionSummary.editingVariantName ? 'bg-indigo-400' : 'bg-emerald-400'
                }`}
              />
            )}
          </button>
        </div>
      </header>

      {/* MAIN WORKSPACE */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Left Tactical Toolbar */}
        <div data-tour-step="2" className="shrink-0 flex h-full">
          <LeftToolbar
            toolMode={toolMode}
            onSelectTool={handleSelectTool}
            zoneShape={zoneShape}
            onSelectZoneShape={setZoneShape}
            drawColor={drawColor}
            onSelectColor={setDrawColor}
            shapeFillColor={shapeFillColor}
            onSelectShapeFillColor={setShapeFillColor}
            shapeStrokeColor={shapeStrokeColor}
            onSelectShapeStrokeColor={setShapeStrokeColor}
            shapeFillOpacity={shapeFillOpacity}
            onChangeShapeFillOpacity={setShapeFillOpacity}
            shapeStrokeStyle={shapeStrokeStyle}
            onSelectShapeStrokeStyle={setShapeStrokeStyle}
            activePlacementType={placementEquipment}
            onSelectEquipmentForPlacement={handleSelectEquipmentForPlacement}
            onAddEquipmentToCenter={handleTapEquipment}
            onUndoDrawing={handleUndoDrawing}
            onClearDrawings={handleClearDrawings}
            onOpenSquadModal={handleOpenSquadModal}
            onOpenFormationsModal={handleOpenFormationsModal}
          />
        </div>

        {/* Center Pitch Area + Player Bars + Timeline */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-slate-950 relative">
          {/* Top Bar: Titulares / Equipo A */}
          <div data-tour-step="4-teamA" className="shrink-0 w-full">
            <PlayerDock
              variant="top"
              pitchMode={boardState.pitchMode}
              activeModality={activeModality}
              squad={squad}
              playersOnPitch={currentFrame.jugadores}
              teamAppearance={boardState.teamAppearance}
              showPlayerNames={Boolean(boardState.showPlayerNames)}
              onToggleShowPlayerNames={handleToggleShowPlayerNames}
              onRemoveTeamFromPitch={handleRemoveTeamFromPitch}
              onStartDragPlayer={handleStartDragPlayer}
              onTogglePlayerOnPitch={handleTogglePlayerOnPitch}
              onOpenSquadModal={handleOpenSquadModal}
              activeJokerColor={activeJokerColor}
              onChangeJokerColor={setActiveJokerColor}
              onRecolorJokersOnPitch={handleRecolorJokersOnPitch}
              onToggleJokerOnPitch={handleToggleJokerOnPitch}
              onClearJokersFromPitch={handleClearJokersFromPitch}
            />
          </div>

          {/* Central Tactical Pitch Container (2D SVG / Real-Time 3D WebGL) */}
          <div
            data-tour-step="4-pitch"
            className="flex-1 min-h-0 p-1.5 sm:p-2.5 flex items-center justify-center relative overflow-hidden"
          >
            {viewMode === '3d' ? (
              <Suspense
                fallback={
                  <div className="relative w-full h-full min-h-0 rounded-xl overflow-hidden border border-emerald-900/70 shadow-2xl bg-slate-950 flex items-center justify-center text-xs font-semibold text-emerald-300">
                    Cargando motor táctico 3D...
                  </div>
                }
              >
                <Pitch3DView
                  ref={pitch3DRef}
                  pitchMode={boardState.pitchMode}
                  isPitchFlipped={Boolean(boardState.isPitchFlipped)}
                  showThirdsZones={Boolean(boardState.showThirdsZones)}
                  players={currentFrame.jugadores}
                  balls={currentFrame.pelotas}
                  prevFrameBalls={prevFrame?.pelotas}
                  isFinalFrame={isFinalFrame}
                  equipment={boardState.equipment}
                  arrows={currentFrame.flechas}
                  zones={currentFrame.zonas}
                  teamAppearance={boardState.teamAppearance}
                  showPlayerNames={Boolean(boardState.showPlayerNames)}
                  isPlaying={isPlaying}
                />
              </Suspense>
            ) : (
              <PitchSVG
                svgRef={svgRef}
                boardCaptureRef={boardContainerRef}
                activeFrameId={currentFrame.id}
                pitchMode={boardState.pitchMode}
                isPitchFlipped={Boolean(boardState.isPitchFlipped)}
                showThirdsZones={Boolean(boardState.showThirdsZones)}
                toolMode={toolMode}
                zoneShape={zoneShape}
                drawColor={drawColor}
                shapeFillColor={shapeFillColor}
                shapeStrokeColor={shapeStrokeColor}
                shapeFillOpacity={shapeFillOpacity}
                shapeStrokeStyle={shapeStrokeStyle}
                players={liveZigzagSample ? liveZigzagSample.players : currentFrame.jugadores}
                balls={liveZigzagSample ? liveZigzagSample.balls : currentFrame.pelotas}
                prevFrameBalls={prevFrame?.pelotas}
                nextFrameBalls={nextFrame?.pelotas}
                isFinalFrame={isFinalFrame}
                equipment={boardState.equipment}
                arrows={
                  liveZigzagSample && activeZigzagTransition && activeZigzagTransition.tRaw < 1
                    ? liveZigzagSample.fromFrame.flechas
                    : currentFrame.flechas
                }
                zones={currentFrame.zonas}
                texts={currentFrame.textos || []}
                teamAppearance={boardState.teamAppearance}
                showPlayerNames={Boolean(boardState.showPlayerNames)}
                playerPhotos={playerPhotos}
                isPlaying={isPlaying}
                cleanCaptureMode={isCapturingClean || isExportingVideo}
                transitionMs={liveZigzagSample || isLoopWrapReset ? 0 : transitionMs}
                placementEquipment={placementEquipment}
                onPlaceEquipmentAt={handlePlaceEquipmentOnPitch}
                selectedItem={selectedItem}
                onSelectItem={setSelectedItem}
                onMovePlayer={handleMovePlayer}
                onMoveBall={handleMoveBall}
                onMoveEquipment={handleMoveEquipment}
                onAddArrow={handleAddArrow}
                onUpdateArrow={handleUpdateArrow}
                onAddZone={handleAddZone}
                onUpdateZone={handleUpdateZone}
                onAddText={handleAddText}
                onMoveText={handleMoveText}
                onDeleteText={handleDeleteText}
                onDeleteArrow={handleDeleteArrow}
                onDeleteZone={handleDeleteZone}
                onDeleteEquipment={handleDeleteEquipment}
                onDeleteBall={handleDeleteBall}
                onRemovePlayerFromPitch={handleRemovePlayerFromPitch}
              />
            )}

            {/* Contextual Action Pill for Selected Item (Anchor Lock, Shape Stroke, Volumetric Scale, Rotate, Delete) */}
            {selectedItem && toolMode === 'mover' && !isPlaying && !isExportingVideo && (
              <div className="absolute bottom-3 right-3 z-20 flex flex-wrap items-center gap-1.5 bg-slate-900/95 border border-slate-700 px-2.5 py-1.5 rounded-full shadow-xl text-xs">
                {selectedItem.kind !== 'zone' && selectedItem.kind !== 'arrow' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedItem.kind === 'player') {
                        setBoardState((prev) => togglePlayerAnchorInState(prev, selectedItem.id));
                      } else if (selectedItem.kind === 'ball') {
                        setBoardState((prev) => toggleBallAnchorInState(prev, selectedItem.id));
                      } else if (selectedItem.kind === 'equipment') {
                        setBoardState((prev) => toggleEquipmentAnchorInState(prev, selectedItem.id));
                      } else if (selectedItem.kind === 'text') {
                        setBoardState((prev) => toggleTextAnchorInState(prev, selectedItem.id));
                      }
                    }}
                    title="Anclar / Desanclar posición cinemática en fotogramas"
                    className={`min-h-[36px] px-2.5 py-1 rounded-full font-semibold flex items-center gap-1 touch-manipulation ${
                      selectedEntityAnchored
                        ? 'bg-amber-600/30 border border-amber-500/60 text-amber-300'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                    }`}
                  >
                    {selectedEntityAnchored ? (
                      <>
                        <Unlock className="w-3.5 h-3.5" /> Desanclar
                      </>
                    ) : (
                      <>
                        <Lock className="w-3.5 h-3.5" /> Anclar
                      </>
                    )}
                  </button>
                )}

                {selectedZone && (
                  <div
                    className="flex items-center gap-1 bg-slate-800 rounded-full px-1 py-0.5 border border-slate-700"
                    role="group"
                    aria-label="Tipo de trazo de la forma"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateZone({ ...selectedZone, strokeStyle: 'solid' })
                      }
                      aria-pressed={selectedZone.strokeStyle === 'solid'}
                      className={`min-h-[36px] px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors touch-manipulation ${
                        selectedZone.strokeStyle === 'solid'
                          ? 'bg-emerald-600 text-white shadow'
                          : 'text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      Continuo
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateZone({ ...selectedZone, strokeStyle: 'dashed' })
                      }
                      aria-pressed={(selectedZone.strokeStyle ?? 'dashed') === 'dashed'}
                      className={`min-h-[36px] px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors touch-manipulation ${
                        (selectedZone.strokeStyle ?? 'dashed') === 'dashed'
                          ? 'bg-emerald-600 text-white shadow'
                          : 'text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      Punteado
                    </button>
                  </div>
                )}

                {selectedEquipment && (
                  <>
                    <div className="flex items-center gap-1 bg-slate-800 rounded-full px-1.5 py-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setBoardState((prev) =>
                            scaleEquipmentInState(
                              prev,
                              selectedEquipment.id,
                              clampEquipmentScale(selectedEquipment.scale) - 0.15
                            )
                          )
                        }
                        aria-label="Reducir escala volumétrica del material"
                        title="Reducir escala volumétrica"
                        className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-full hover:bg-slate-700 text-slate-200 touch-manipulation"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="text-[11px] font-mono text-emerald-300 min-w-[30px] text-center">
                        {clampEquipmentScale(selectedEquipment.scale).toFixed(1)}x
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setBoardState((prev) =>
                            scaleEquipmentInState(
                              prev,
                              selectedEquipment.id,
                              clampEquipmentScale(selectedEquipment.scale) + 0.15
                            )
                          )
                        }
                        aria-label="Aumentar escala volumétrica del material"
                        title="Aumentar escala volumétrica"
                        className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-full hover:bg-slate-700 text-slate-200 touch-manipulation"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setBoardState((prev) =>
                          rotateEquipmentInState(prev, selectedEquipment.id, 45)
                        )
                      }
                      className="px-2 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-sky-300 font-semibold flex items-center gap-1"
                    >
                      <RotateCw className="w-3.5 h-3.5" /> Rotar
                    </button>
                  </>
                )}
                {selectedBall && boardWorkMode === 'animation' && (
                  <div
                    className="flex items-center gap-1 bg-slate-800 rounded-full px-1 py-0.5 border border-slate-700"
                    role="group"
                    aria-label="Trayectoria del balón"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setBoardState((prev) =>
                          setBallTrajectoryInState(prev, selectedBall.id, 'raso')
                        )
                      }
                      aria-pressed={(selectedBall.trajectory ?? 'raso') === 'raso'}
                      title="Pase raso / recto a nivel del césped"
                      className={`min-h-[36px] px-3 py-1 rounded-full text-[11px] font-semibold transition-colors touch-manipulation ${
                        (selectedBall.trajectory ?? 'raso') === 'raso'
                          ? 'bg-emerald-600 text-white shadow'
                          : 'text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      Raso / Recto
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBoardState((prev) =>
                          setBallTrajectoryInState(prev, selectedBall.id, 'aereo')
                        )
                      }
                      aria-pressed={selectedBall.trajectory === 'aereo'}
                      title="Pase aéreo / bombeado con arco parabólico"
                      className={`min-h-[36px] px-3 py-1 rounded-full text-[11px] font-semibold transition-colors touch-manipulation ${
                        selectedBall.trajectory === 'aereo'
                          ? 'bg-sky-600 text-white shadow'
                          : 'text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      Aéreo / Bombeado
                    </button>
                  </div>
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
                    } else if (selectedItem.kind === 'text') {
                      setBoardState((prev) => deleteTextAnnotationInState(prev, selectedItem.id));
                    } else if (selectedItem.kind === 'zone') {
                      handleDeleteZone(selectedItem.id);
                    } else if (selectedItem.kind === 'arrow') {
                      handleDeleteArrow(selectedItem.id);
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
                  aria-label="Cerrar menú contextual del elemento seleccionado"
                  className="min-w-[28px] min-h-[28px] flex items-center justify-center text-slate-300 hover:text-white touch-manipulation"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Equipment Placement Mode Banner */}
            {placementEquipment && viewMode === '2d' && !isPlaying && !isExportingVideo && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 bg-slate-900/95 border border-amber-400/70 text-amber-200 px-3 py-1.5 rounded-full shadow-xl text-xs font-semibold flex items-center gap-2">
                <span>
                  Toca la cancha para ubicar:{' '}
                  <strong className="text-white">
                    {EQUIPMENT_CATALOG.find((e) => e.type === placementEquipment)?.label ||
                      placementEquipment}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setPlacementEquipment(null)}
                  className="px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
                >
                  Cancelar
                </button>
              </div>
            )}

            {/* Quick Return to AI Assistant Pill when inspecting pitch with an active session / variant */}
            {!isAiOpen &&
              !isCapturingClean &&
              !isExportingVideo &&
              (aiSessionSummary.editingVariantName || aiSessionSummary.hasSession) && (
                <button
                  type="button"
                  onClick={handleOpenAiPanel}
                  aria-label="Volver al Asistente Metodológico IA"
                  className={`absolute right-2.5 sm:right-3 z-20 ${
                    selectedItem && toolMode === 'mover' && !isPlaying
                      ? 'top-2.5'
                      : 'bottom-2.5 sm:bottom-3'
                  } ${
                    aiSessionSummary.editingVariantName ? 'flex' : 'flex lg:hidden'
                  } items-center gap-1.5 max-w-[calc(100%-1.25rem)] min-h-[38px] px-3 py-1.5 rounded-full shadow-xl backdrop-blur-md border text-[11px] font-bold touch-manipulation transition-colors ${
                    aiSessionSummary.editingVariantName
                      ? 'bg-indigo-950/95 hover:bg-indigo-900 border-indigo-400/75 text-indigo-100'
                      : 'bg-slate-900/95 hover:bg-slate-800 border-emerald-500/70 text-emerald-200'
                  }`}
                >
                  {aiSessionSummary.editingVariantName ? (
                    <>
                      <Pencil className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                      <span className="truncate max-w-[140px] sm:max-w-[200px]">
                        Editando: {aiSessionSummary.editingVariantName}
                      </span>
                      <span className="shrink-0 px-2 py-0.5 rounded-full bg-indigo-500/30 border border-indigo-300/50 text-white text-[10px] font-extrabold whitespace-nowrap">
                        Volver a IA
                      </span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="whitespace-nowrap">
                        {aiSessionSummary.isLoading ? 'IA generando...' : 'Volver a IA'}
                      </span>
                    </>
                  )}
                </button>
              )}

            {/* Toast Notification */}
            {toast && (
              <div
                className={`absolute top-3 left-1/2 -translate-x-1/2 z-30 bg-slate-900/95 border border-emerald-500/60 text-emerald-200 px-3.5 py-2 rounded-full shadow-xl text-xs font-semibold flex items-center gap-2 ${
                  toast.canUndo ? 'pointer-events-auto' : 'pointer-events-none'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{toast.message}</span>
                {toast.canUndo && (
                  <button
                    type="button"
                    onClick={() => {
                      setToast(null);
                      handleUndoDrawing();
                    }}
                    className="ml-1 px-2.5 py-0.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold touch-manipulation"
                  >
                    Deshacer
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Bottom Bar: Suplentes / Equipo B / Rival */}
          <div data-tour-step="4-teamB" className="shrink-0 w-full">
            <PlayerDock
              variant="bottom"
              pitchMode={boardState.pitchMode}
              activeModality={activeModality}
              squad={squad}
              playersOnPitch={currentFrame.jugadores}
              teamAppearance={boardState.teamAppearance}
              showPlayerNames={Boolean(boardState.showPlayerNames)}
              onToggleShowPlayerNames={handleToggleShowPlayerNames}
              onRemoveTeamFromPitch={handleRemoveTeamFromPitch}
              onStartDragPlayer={handleStartDragPlayer}
              onTogglePlayerOnPitch={handleTogglePlayerOnPitch}
              onOpenSquadModal={handleOpenSquadModal}
            />
          </div>

          {/* Bottom Timeline Bar (Animation Mode) vs Static Free-Canvas Consolidation Bar (Directive 6) */}
          <div data-tour-step="4" className="shrink-0 w-full">
            {boardWorkMode === 'animation' ? (
              <TimelineBar
                frames={boardState.frames}
                activeFrameIndex={displayFrameIndex}
                isPlaying={isPlaying}
                speed={speed}
                smartPassingEnabled={smartPassingEnabled}
                onToggleSmartPassing={() => setSmartPassingEnabled((v) => !v)}
                onTogglePlay={handleTogglePlay}
                onPrevFrame={handlePrevFrame}
                onNextFrame={handleNextFrame}
                onSelectFrame={handleSelectFrame}
                onRecordFrame={handleRecordFrame}
                onDeleteFrame={handleDeleteFrame}
                onChangeSpeed={setSpeed}
              />
            ) : (
              <div className="shrink-0 bg-slate-900 border-t border-slate-800 px-2 py-1.5 md:px-3 md:py-2 flex items-center justify-between gap-2 z-20 text-[11px] md:text-xs">
                <div className="flex items-center gap-1.5 md:gap-2 text-slate-300 min-w-0">
                  <PenTool className="w-3.5 h-3.5 md:w-4 md:h-4 text-sky-400 shrink-0" />
                  <span className="truncate">
                    <strong className="text-white">Pizarra Estática:</strong>{' '}
                    <span className="hidden sm:inline">diseña libremente sin generar fotogramas intermedios.</span>
                    <span className="sm:hidden">edición libre</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleSetBoardWorkMode('animation')}
                  className="shrink-0 px-2.5 md:px-3 py-1 md:py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-bold flex items-center gap-1.5 shadow whitespace-nowrap touch-manipulation"
                >
                  <Clapperboard className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Fijar Marco Inicial y Animar</span>
                  <span className="sm:hidden">Animar</span>
                </button>
              </div>
            )}
          </div>
        </main>

        {/* Right Collapsible Multimodal AI Assistant Panel (lazy-mounted on first open, kept alive when hidden) */}
        {hasMountedAiPanel && (
          <Suspense fallback={null}>
            <AiAssistantPanel
              isOpen={isAiOpen}
              onClose={handleCloseAiPanel}
              pitchMode={boardState.pitchMode}
              isPitchFlipped={Boolean(boardState.isPitchFlipped)}
              currentBoardState={boardState}
              teamAppearance={boardState.teamAppearance}
              playerPhotos={playerPhotos}
              trainerContextMemory={activeProfile.preferences.aiContextualMemory}
              onCaptureBoard={handleCaptureBoardForAi}
              onLoadScenario={handleLoadScenario}
              onLoadBoardSnapshot={handleLoadBoardSnapshot}
              onApplyVoiceTactics={handleApplyVoiceTactics}
              onSaveToLibrary={handleSaveAiToLibrary}
              onResultGenerated={setLastAiResult}
              onAnchoredScenarioChange={setCurrentAnchoredScenario}
              onModalityChange={setActiveModality}
              onEnterVariantEditMode={handleEnterVariantEditMode}
              onSessionSummaryChange={setAiSessionSummary}
              projectResetKey={projectResetKey}
              externalProgression={restoredProgression}
              externalPromptDraft={tourSamplePrompt}
            />
          </Suspense>
        )}
      </div>

      {/* Floating External Drag Ghost (Touch & Mouse) */}
      {externalDrag && (
        <div
          className="fixed z-50 pointer-events-none -translate-x-1/2 -translate-y-1/2"
          style={{ left: externalDrag.x, top: externalDrag.y }}
        >
          {externalDrag.kind === 'player' ? (
            externalDrag.player.rolEntidad === 'staff' ? (
              <div
                className="w-10 h-10 rounded-lg border-2 shadow-2xl flex items-center justify-center font-black text-xs bg-slate-900 text-amber-300"
                style={{
                  borderColor:
                    externalDrag.player.equipo === 'A'
                      ? boardState.teamAppearance.colorA
                      : boardState.teamAppearance.colorB,
                }}
              >
                {externalDrag.player.sigla || externalDrag.player.posicion}
              </div>
            ) : externalDrag.player.fotoDataUrl ? (
              <div className="relative w-10 h-10">
                <img
                  src={externalDrag.player.fotoDataUrl}
                  alt={`Foto de ${externalDrag.player.nombre}, dorsal ${externalDrag.player.dorsal}`}
                  width={40}
                  height={40}
                  className="w-10 h-10 rounded-full object-cover border-2 shadow-2xl"
                  style={{
                    borderColor:
                      externalDrag.player.equipo === 'A'
                        ? boardState.teamAppearance.colorA
                        : boardState.teamAppearance.colorB,
                  }}
                />
                <span
                  className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-black border border-white"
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
                </span>
              </div>
            ) : (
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
            )
          ) : (
            <div className="px-3 py-1.5 rounded-full bg-emerald-600 text-white border border-white/80 text-xs font-bold shadow-2xl uppercase">
              + {externalDrag.eqType}
            </div>
          )}
        </div>
      )}

      {/* MODALS (Lazy-loaded on open to minimize initial main-thread JS) */}
      <Suspense fallback={null}>
        {squadModalOpen && (
          <div data-tour-elevated-modal="true" className="relative z-[75]">
            <SquadModal
              isOpen={squadModalOpen}
              onClose={() => setSquadModalOpen(false)}
              squad={squad}
              onUpdateSquad={handleUpdateSquad}
              teamAppearance={boardState.teamAppearance}
              onUpdateTeamAppearance={(teamAppearance: TeamAppearance) =>
                setBoardState((prev) => ({ ...prev, teamAppearance }))
              }
            />
          </div>
        )}

        {formationsModalOpen && (
          <div data-tour-elevated-modal="true" className="relative z-[75]">
            <FormationsModal
              isOpen={formationsModalOpen}
              onClose={() => setFormationsModalOpen(false)}
              pitchMode={boardState.pitchMode}
              isPitchFlipped={Boolean(boardState.isPitchFlipped)}
              showPlayerNames={Boolean(boardState.showPlayerNames)}
              customSystems={customSystems}
              playersOnPitch={currentFrame.jugadores}
              onApplySystem={handleApplySystem}
              onToggleShowPlayerNames={handleToggleShowPlayerNames}
              onRemoveTeamFromPitch={handleRemoveTeamFromPitch}
              onSaveCustomSystem={(sys) => setCustomSystems((prev) => [sys, ...prev])}
              onDeleteCustomSystem={(id) =>
                setCustomSystems((prev) => prev.filter((s) => s.id !== id))
              }
            />
          </div>
        )}

        {libraryModalOpen && (
          <LibraryModal
            isOpen={libraryModalOpen}
            onClose={() => setLibraryModalOpen(false)}
            exercises={library}
            teamAppearance={boardState.teamAppearance}
            playerPhotos={playerPhotos}
            onSaveCurrentBoard={handleSaveManualToLibrary}
            onOverwriteExercise={handleOverwriteLibraryExercise}
            onLoadExercise={handleLoadExerciseFromLibrary}
            onDeleteExercise={(id) =>
              setLibrary((prev) => prev.filter((e) => e.id !== id))
            }
          />
        )}

        {pdfModalOpen && (
          <div data-tour-elevated-modal="true" className="relative z-[75]">
            <PdfExportModal
              isOpen={pdfModalOpen}
              onClose={() => setPdfModalOpen(false)}
              boardState={boardState}
              lastAiResult={lastAiResult}
              playerPhotos={playerPhotos}
              onExportSuccess={showToast}
            />
          </div>
        )}

        {settingsModalOpen && (
          <SettingsModal
            isOpen={settingsModalOpen}
            onClose={() => setSettingsModalOpen(false)}
            onResetBoardToDefault={() => {
              stopPlayback();
              setSelectedItem(null);
              setBoardState(sanitizeBoardState(INITIAL_BOARD_STATE));
              showToast('Pizarra reiniciada al parado inicial');
            }}
            onTotalDeterministicReset={() => setNewProjectModalOpen(true)}
            profiles={profiles}
            activeProfile={activeProfile}
            onSwitchProfile={handleSwitchProfile}
            onCreateProfile={handleCreateProfile}
            onUpdateProfileContext={handleUpdateProfileContext}
          />
        )}

        {newProjectModalOpen && (
          <ConfirmNewProjectModal
            isOpen={newProjectModalOpen}
            onCancel={() => setNewProjectModalOpen(false)}
            onConfirm={() => {
              setNewProjectModalOpen(false);
              handleTotalDeterministicReset();
            }}
          />
        )}

        {upgradeModalFeature && (
          <UpgradeProModal
            isOpen={Boolean(upgradeModalFeature)}
            feature={upgradeModalFeature}
            account={account}
            onClose={closeUpgradeModal}
          />
        )}
      </Suspense>

      <OnboardingMissionsTour
        isOpen={isMissionsTourOpen}
        onClose={() => setIsMissionsTourOpen(false)}
        onStepChange={(step) => {
          if (step === 5 || step === 6) {
            handleOpenAiPanel();
          }
        }}
        onInsertSamplePrompt={(text) => {
          handleOpenAiPanel();
          setTourSamplePrompt({ text, seq: Date.now() });
        }}
      />
    </div>
  );
}

export default TacticalWorkspace;
