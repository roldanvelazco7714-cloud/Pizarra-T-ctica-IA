import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  X,
  ImagePlus,
  Camera,
  Send,
  Loader2,
  PlayCircle,
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Clock,
  Target,
  ClipboardList,
  ShieldAlert,
  Lightbulb,
  FileText,
  StopCircle,
  Mic,
  MicOff,
  Wand2,
  Crown,
  Save,
  RotateCcw,
  Lock,
  Unlock,
  Plus,
  Star,
  ThumbsDown,
  Check,
  Trash2,
  Pencil,
} from 'lucide-react';
import {
  BoardState,
  GeminiExerciseResponse,
  GeminiScenario,
  PitchArrow,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  TeamAppearance,
} from '../types/tactical';
import {
  GEMINI_VISION_MODEL_ID,
  QuotaExceededError,
  UploadedVideoFrame,
  VideoTimelineMeta,
  buildCompactBoardSnapshot,
  generateTacticalExercise,
  isIncrementalEditPrompt,
  resolveClientAiModel,
} from '../services/geminiService';
import {
  QUICK_MATERIAL_LABELS,
  compileAiScenarioToBoardState,
  mapMaterialLabelsToEquipmentTypes,
} from '../engine/aiScenarioMapper';
import {
  AnchoredScenario,
  boardStateToLockedGeminiScenario,
  buildAnchoredVariantPrompt,
  captureAnchoredScenarioFromBoard,
  readAnchoredScenarioFromStorage,
  saveAnchoredScenarioToStorage,
  upsertVariantInExerciseResponse,
} from '../engine/anchoredScenarioMemory';
import { parseRondoRequest } from '../engine/rondoEngine';
import {
  CoachProfileMemory,
  addCorrectedAntipatternToProfile,
  addModelPatternToProfile,
  readCoachProfileMemory,
  resetBaseRulesInProfile,
  saveCoachProfileMemory,
  serializeCoachProfileForPrompt,
  updateAntipatternInProfile,
  updateModelPatternTitleInProfile,
} from '../engine/coachProfileMemory';
import {
  ParsedVoiceTactics,
  parseTacticalVoiceCommand,
} from '../services/voiceTacticalParser';
import { useAuth } from '../context/AuthContext';
import { FREE_PLAN_LIMITS } from '../types/subscription';
import {
  AI_COOLDOWN_MS,
  VOICE_APPLY_COOLDOWN_MS,
  checkAiRateLimit,
  formatRateLimitMessage,
  recordAiRequest,
} from '../utils/rateLimiter';
import { sanitizeMultilineText, sanitizeText } from '../utils/sanitize';

function clampVariantCoord(v: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, v)) * 10) / 10;
}

/**
 * Compares two compiled boards to detect whether a generated Variant (`scenarios[1]`)
 * is functionally an identical clone of the Base (`scenarios[0]`).
 */
export function areCompiledBoardsEquivalent(
  base: BoardState,
  candidate: BoardState
): boolean {
  if (base.pitchMode !== candidate.pitchMode) return false;
  if (base.equipment.length !== candidate.equipment.length) return false;
  if (base.frames.length !== candidate.frames.length) return false;

  const baseEqKey = base.equipment
    .map((e) => `${e.tipo}:${Math.round(e.x)}:${Math.round(e.y)}`)
    .sort()
    .join('|');
  const candEqKey = candidate.equipment
    .map((e) => `${e.tipo}:${Math.round(e.x)}:${Math.round(e.y)}`)
    .sort()
    .join('|');
  if (baseEqKey !== candEqKey) return false;

  for (let fi = 0; fi < base.frames.length; fi++) {
    const bf = base.frames[fi];
    const cf = candidate.frames[fi];
    if (!bf || !cf) return false;
    if (bf.jugadores.length !== cf.jugadores.length) return false;
    if (bf.flechas.length !== cf.flechas.length) return false;

    const baseJokers = bf.jugadores.filter((p) => p.equipo === 'neutral').length;
    const candJokers = cf.jugadores.filter((p) => p.equipo === 'neutral').length;
    if (baseJokers !== candJokers) return false;

    for (let pi = 0; pi < bf.jugadores.length; pi++) {
      const bp = bf.jugadores[pi];
      const cp = cf.jugadores[pi];
      if (!bp || !cp) return false;
      if (bp.equipo !== cp.equipo) return false;
      if (Math.hypot(bp.x - cp.x, bp.y - cp.y) >= 2.2) return false;
    }

    for (let ai = 0; ai < bf.flechas.length; ai++) {
      const ba = bf.flechas[ai];
      const ca = cf.flechas[ai];
      if (!ba || !ca) return false;
      if (
        Math.hypot(ba.x1 - ca.x1, ba.y1 - ca.y1) >= 2.2 ||
        Math.hypot(ba.x2 - ca.x2, ba.y2 - ca.y2) >= 2.2
      ) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Applies a tangible geometric & tactical progression on top of a compiled Base board
 * when generating from scratch (`isBaseAnchored === false`) so `scenarios[1]` is
 * never a clone of `scenarios[0]`.
 */
export function buildProgressedUnlockedVariantBoard(
  baseBoard: BoardState,
  variantTitle: string,
  variantDescription: string
): BoardState {
  const cloned = JSON.parse(JSON.stringify(baseBoard)) as BoardState;
  if (cloned.frames.length === 0) return cloned;

  const firstFrame = cloned.frames[0];
  const allPts = [
    ...firstFrame.jugadores.map((p) => ({ x: p.x, y: p.y })),
    ...cloned.equipment.map((e) => ({ x: e.x, y: e.y })),
  ];
  const minX = allPts.length > 0 ? Math.min(...allPts.map((p) => p.x)) : 20;
  const maxX = allPts.length > 0 ? Math.max(...allPts.map((p) => p.x)) : 80;
  const minY = allPts.length > 0 ? Math.min(...allPts.map((p) => p.y)) : 20;
  const maxY = allPts.length > 0 ? Math.max(...allPts.map((p) => p.y)) : 80;
  const centerX = clampVariantCoord((minX + maxX) / 2, 20, 80);
  const centerY = clampVariantCoord((minY + maxY) / 2, 20, 80);

  const cue = `${variantTitle} ${variantDescription}`.toLowerCase();
  const wantsMiniGoals =
    /\b(arco|arcos|porter[ií]a|porter[ií]as|finalizaci[oó]n|gol|remate|transici[oó]n)\b/i.test(
      cue
    );

  if (wantsMiniGoals) {
    const leftGoalX = clampVariantCoord(Math.min(minX - 6, 12), 7, 26);
    const rightGoalX = clampVariantCoord(Math.max(maxX + 6, 88), 74, 93);
    const existingGoalCount = cloned.equipment.filter((e) => e.tipo === 'arco').length;
    const addedGoals: PitchEquipment[] = [
      {
        id: `eq-var-goal-l-${existingGoalCount + 1}`,
        tipo: 'arco',
        x: leftGoalX,
        y: centerY,
        color: '#ffffff',
        rotation: 90,
        scale: 0.85,
      },
      {
        id: `eq-var-goal-r-${existingGoalCount + 2}`,
        tipo: 'arco',
        x: rightGoalX,
        y: centerY,
        color: '#ffffff',
        rotation: -90,
        scale: 0.85,
      },
    ];
    cloned.equipment = [...cloned.equipment, ...addedGoals];

    const lastIdx = cloned.frames.length - 1;
    cloned.frames = cloned.frames.map((frame, fi) => {
      if (fi < Math.max(1, lastIdx - 1)) return frame;
      const targetGoalX = fi === lastIdx ? rightGoalX - 3 : rightGoalX - 9;
      const attackers = frame.jugadores.filter((p) => p.equipo === 'A');
      const leadAttacker = attackers[attackers.length - 1] ?? frame.jugadores[0];
      const nextPlayers = frame.jugadores.map((p) =>
        leadAttacker && p.id === leadAttacker.id
          ? {
              ...p,
              x: clampVariantCoord(p.x + (targetGoalX - p.x) * 0.45, 10, 88),
              y: clampVariantCoord(p.y + (centerY - p.y) * 0.4, 12, 88),
            }
          : p
      );
      const movedLead = nextPlayers.find((p) => leadAttacker && p.id === leadAttacker.id);
      const finishArrow: PitchArrow | null = movedLead
        ? {
            id: `arr-var-finish-${fi + 1}`,
            tipo: 'pase',
            x1: movedLead.x,
            y1: movedLead.y,
            x2: rightGoalX - 2,
            y2: centerY,
            color: '#facc15',
            trajectory: 'raso',
          }
        : null;
      const nextBalls = frame.pelotas.map((b, bi) =>
        bi === 0 && movedLead
          ? {
              ...b,
              x: fi === lastIdx ? rightGoalX - 3 : movedLead.x,
              y: fi === lastIdx ? centerY : movedLead.y,
            }
          : b
      );
      return {
        ...frame,
        jugadores: nextPlayers,
        pelotas: nextBalls,
        flechas: finishArrow ? [...frame.flechas, finishArrow] : frame.flechas,
      };
    });

    return cloned;
  }

  // Primary progression: add 2 exterior support jokers (C1/C2 or next available) with
  // dynamic lateral support movement and updated passing lanes across all frames.
  const existingJokers = firstFrame.jugadores.filter((p) => p.equipo === 'neutral');
  const usedJokerNums = new Set(existingJokers.map((p) => p.dorsal));
  const freeJokerNums: number[] = [];
  for (let n = 1; n <= 8 && freeJokerNums.length < 2; n++) {
    if (!usedJokerNums.has(n)) freeJokerNums.push(n);
  }

  if (freeJokerNums.length >= 2) {
    const hasYellowPlayers = firstFrame.jugadores.some(
      (p) =>
        p.equipo === 'C' ||
        (typeof p.customColor === 'string' && /eab308|facc15/i.test(p.customColor))
    );
    const jokerColor = hasYellowPlayers ? '#38bdf8' : '#a3e635';
    const topSupportY = clampVariantCoord(Math.min(minY - 7, 14), 8, 24);
    const botSupportY = clampVariantCoord(Math.max(maxY + 7, 86), 76, 92);

    const [jNum1, jNum2] = freeJokerNums;
    cloned.frames = cloned.frames.map((frame, fi) => {
      const lateralShift = fi % 2 === 0 ? -5.5 : 5.5;
      const j1X = clampVariantCoord(centerX + lateralShift, 14, 86);
      const j2X = clampVariantCoord(centerX - lateralShift, 14, 86);

      const joker1: PitchPlayer = {
        id: `joker-C${jNum1}`,
        dorsal: jNum1,
        nombre: `Comodín ${jNum1}`,
        sigla: `C${jNum1}`,
        equipo: 'neutral',
        customColor: jokerColor,
        customTextColor: '#0f172a',
        x: j1X,
        y: topSupportY,
      };
      const joker2: PitchPlayer = {
        id: `joker-C${jNum2}`,
        dorsal: jNum2,
        nombre: `Comodín ${jNum2}`,
        sigla: `C${jNum2}`,
        equipo: 'neutral',
        customColor: jokerColor,
        customTextColor: '#0f172a',
        x: j2X,
        y: botSupportY,
      };

      const targetJoker = fi % 2 === 0 ? joker1 : joker2;
      const primaryBall = frame.pelotas[0];
      const passer =
        frame.jugadores.find((p) => p.equipo === 'A') ?? frame.jugadores[0];
      const originX = primaryBall ? primaryBall.x : passer?.x ?? centerX;
      const originY = primaryBall ? primaryBall.y : passer?.y ?? centerY;

      const supportPassArrow: PitchArrow = {
        id: `arr-var-support-${fi + 1}`,
        tipo: 'pase',
        x1: originX,
        y1: originY,
        x2: targetJoker.x,
        y2: targetJoker.y,
        color: jokerColor,
        trajectory: 'raso',
      };

      return {
        ...frame,
        jugadores: [...frame.jugadores, joker1, joker2],
        flechas: [...frame.flechas, supportPassArrow],
      };
    });

    return cloned;
  }

  // Fallback progression when 7-8 jokers are already present: high-press shift + diagonal pass
  cloned.frames = cloned.frames.map((frame, fi) => {
    const ball = frame.pelotas[0] ?? { x: centerX, y: centerY };
    const nextPlayers = frame.jugadores.map((p) => {
      if (p.equipo !== 'B') return p;
      const dx = ball.x - p.x;
      const dy = ball.y - p.y;
      const dist = Math.hypot(dx, dy) || 1;
      const stepPull = Math.min(5.5, dist * 0.28);
      return {
        ...p,
        x: clampVariantCoord(p.x + (dx / dist) * stepPull, 8, 92),
        y: clampVariantCoord(p.y + (dy / dist) * stepPull, 10, 90),
      };
    });
    const diagonalArrow: PitchArrow = {
      id: `arr-var-switch-${fi + 1}`,
      tipo: 'movimiento',
      x1: ball.x,
      y1: ball.y,
      x2: clampVariantCoord(100 - ball.x, 15, 85),
      y2: clampVariantCoord(100 - ball.y, 15, 85),
      color: '#38bdf8',
      trajectory: 'raso',
    };
    return {
      ...frame,
      jugadores: nextPlayers,
      flechas: [...frame.flechas, diagonalArrow],
    };
  });

  return cloned;
}

/**
 * Ensures `scenarios[1]` generated without an anchored lock (`isBaseAnchored === false`)
 * delivers a genuine tactical progression over `scenarios[0]` rather than an identical clone.
 */
export function ensureDistinctUnlockedVariant(
  baseScenario: GeminiScenario,
  candidateScenario: GeminiScenario,
  baseCompiled: BoardState,
  compileOptions: {
    activePitchMode: PitchMode;
    isPitchFlipped: boolean;
    teamAppearance: TeamAppearance;
    coachProfile: CoachProfileMemory;
  }
): GeminiScenario {
  const variantOwnPrompt = `${candidateScenario.nombre || ''} ${candidateScenario.descripcion || ''}`.trim();
  const candidateCompiled = compileAiScenarioToBoardState(
    {
      ...candidateScenario,
      tacticalPrompt: variantOwnPrompt || undefined,
    },
    {
      activePitchMode: compileOptions.activePitchMode,
      isPitchFlipped: compileOptions.isPitchFlipped,
      tacticalPrompt: variantOwnPrompt || undefined,
      teamAppearance: compileOptions.teamAppearance,
      coachProfile: compileOptions.coachProfile,
    }
  );

  if (!areCompiledBoardsEquivalent(baseCompiled, candidateCompiled)) {
    return {
      ...candidateScenario,
      tacticalPrompt: variantOwnPrompt || candidateScenario.tacticalPrompt,
    };
  }

  const rawTitle = (candidateScenario.nombre || '').trim();
  const baseTitle = (baseScenario.nombre || '').trim();
  const resolvedTitle =
    rawTitle && rawTitle.toLowerCase() !== baseTitle.toLowerCase()
      ? rawTitle
      : `Variante: ${baseTitle || 'Progresión táctica con apoyos'}`;
  const resolvedDescription =
    (candidateScenario.descripcion || '').trim() ||
    'Progresión táctica con comodines exteriores de apoyo y nuevas líneas de pase.';

  const progressedBoard = buildProgressedUnlockedVariantBoard(
    baseCompiled,
    resolvedTitle,
    resolvedDescription
  );

  return boardStateToLockedGeminiScenario(progressedBoard, {
    nombre: resolvedTitle,
    descripcion: resolvedDescription,
    tacticalPrompt: variantOwnPrompt || resolvedTitle,
  });
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export type CoachModalityOption = 'Fútbol 11' | 'Fútbol 9' | 'Fútbol 7' | 'Fútbol 5';

export const DEFAULT_QUICK_TACTICAL_PARAMS = {
  modalidad: 'Fútbol 11' as CoachModalityOption,
  espacio: 'Cancha completa',
  lineasTrabajo: 'Todo el equipo',
  cantidadJugadores: '',
  objetivoTactico: '',
  selectedMaterials: ['Conos', 'Platos', 'Pelotas', 'Arcos móviles'] as string[],
};

export function resolveEspacioLabelFromPitchMode(mode: PitchMode): string {
  switch (mode) {
    case 'f11_carriles':
      return 'Fútbol 11 (5 Carriles)';
    case 'f9_carriles':
      return 'Fútbol 9 (5 Carriles)';
    case 'media':
      return 'Media cancha';
    case 'media_carriles':
      return 'Media Cancha (5 Carriles)';
    case 'area':
      return 'Área + zona de finalización';
    case 'liso':
      return 'Campo liso';
    case 'liso_pasillos_h':
      return 'Campo liso - Pasillos horizontales';
    case 'liso_pasillos_v':
      return 'Campo liso - Pasillos verticales';
    case 'f9':
    case 'f11':
    default:
      return 'Cancha completa';
  }
}

export function resolveModalityFromPitchMode(
  mode: PitchMode,
  fallback: CoachModalityOption = DEFAULT_QUICK_TACTICAL_PARAMS.modalidad
): CoachModalityOption {
  if (mode === 'f9' || mode === 'f9_carriles') return 'Fútbol 9';
  if (mode === 'f11' || mode === 'f11_carriles') return 'Fútbol 11';
  return fallback;
}

interface AiAssistantPanelProps {
  isOpen: boolean;
  onClose: () => void;
  pitchMode: PitchMode;
  isPitchFlipped?: boolean;
  currentBoardState?: BoardState;
  teamAppearance: TeamAppearance;
  playerPhotos?: Readonly<Record<string, string>>;
  trainerContextMemory?: string;
  onCaptureBoard: () => Promise<{ base64: string; mimeType: string }>;
  onLoadScenario: (scenario: GeminiScenario) => void;
  onLoadBoardSnapshot?: (snapshot: BoardState, label?: string) => void;
  onApplyVoiceTactics?: (parsed: ParsedVoiceTactics) => void;
  onSaveToLibrary: (
    response: GeminiExerciseResponse,
    scenario: GeminiScenario
  ) => Promise<boolean> | boolean | void;
  onResultGenerated?: (response: GeminiExerciseResponse) => void;
  onAnchoredScenarioChange?: (anchored: AnchoredScenario | null) => void;
  onModalityChange?: (modality: CoachModalityOption) => void;
  projectResetKey?: number;
  externalProgression?: {
    response: GeminiExerciseResponse | null;
    anchored: AnchoredScenario | null;
    restoreKey: number;
  } | null;
  externalPromptDraft?: {
    text: string;
    seq: number;
  } | null;
}

const VIDEO_INLINE_MAX_BYTES = 2.2 * 1024 * 1024;

export const DT_METHODOLOGY_RULES_STORAGE_KEY = 'pizarra_dt_methodology_rules';
export const DEFAULT_DT_METHODOLOGY_RULES = [
  '- Respetar ocupación racional de los 5 carriles (sin acumular dos jugadores en la misma altura y carril).',
  '- Priorizar perfilamientos corporales orientados hacia adelante y pases con intención de superar líneas.',
  '- Sincronizar apoyo-ruptura (tercer hombre) en cada progresión hacia los conos o espacios libres.',
  '- Mantener dorsales claros y etiquetas genéricas (Jugador 1..11 / Rival 1..11), sin escribir puestos sobre las fichas.',
].join('\n');

function readStoredDtRules(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_DT_METHODOLOGY_RULES;
    }
    const stored = window.localStorage.getItem(DT_METHODOLOGY_RULES_STORAGE_KEY);
    return stored !== null ? stored : DEFAULT_DT_METHODOLOGY_RULES;
  } catch {
    return DEFAULT_DT_METHODOLOGY_RULES;
  }
}

function applySpaceSelectionToScenario(
  scenario: GeminiScenario,
  espacioSelection: string,
  modalidadSelection?: CoachModalityOption,
  context?: { currentPitchMode?: PitchMode; promptText?: string }
): GeminiScenario {
  let tipoCancha = scenario.tipoCancha;
  let dividirEnTercios = scenario.dividirEnTercios;
  const lowerSpace = espacioSelection.toLowerCase();
  const promptText = context?.promptText ?? '';

  // Media Cancha sync: from ESPACIO, or from explicit "media cancha" in prompt (never from "salida del arco")
  const spaceWantsHalf = lowerSpace.includes('media cancha');
  const spaceWantsFull = lowerSpace.includes('cancha completa');
  const promptWantsHalf =
    spaceWantsFull &&
    /media\s*cancha|medio\s*campo|mitad\s+de\s+(?:la\s+)?cancha/i.test(promptText);
  const wantsHalfPitch = spaceWantsHalf || promptWantsHalf;
  const wantsFiveLanes =
    /carriles/.test(lowerSpace) ||
    /(?:5|cinco)\s*carriles/i.test(promptText) ||
    (wantsHalfPitch && context?.currentPitchMode === 'media_carriles');

  if (lowerSpace.includes('campo liso')) {
    tipoCancha = /pasillos/.test(lowerSpace)
      ? /vertical/.test(lowerSpace)
        ? 'liso_pasillos_v'
        : 'liso_pasillos_h'
      : 'liso';
  } else if (wantsHalfPitch) {
    tipoCancha = wantsFiveLanes ? 'media_carriles' : 'media';
  } else if (spaceWantsFull) {
    // Prevent AI from switching to half-pitch/area on "salida del arco" when Cancha completa is selected
    if (tipoCancha === 'media' || tipoCancha === 'media_carriles' || tipoCancha === 'area') {
      tipoCancha =
        modalidadSelection === 'Fútbol 9'
          ? wantsFiveLanes
            ? 'f9_carriles'
            : 'f9'
          : wantsFiveLanes
            ? 'f11_carriles'
            : 'f11';
    } else if (modalidadSelection === 'Fútbol 9' && tipoCancha === 'f11') {
      tipoCancha = wantsFiveLanes ? 'f9_carriles' : 'f9';
    }
  } else if (lowerSpace.includes('fútbol 9') || lowerSpace.includes('futbol 9')) {
    tipoCancha = /carriles/.test(lowerSpace) ? 'f9_carriles' : 'f9';
  } else if (modalidadSelection === 'Fútbol 9') {
    if (
      /carriles/.test(lowerSpace) &&
      (tipoCancha === 'f9' || tipoCancha === 'f11' || tipoCancha === 'f11_carriles')
    ) {
      tipoCancha = 'f9_carriles';
    } else if (tipoCancha === 'f11') {
      tipoCancha = 'f9';
    }
  } else if (/carriles/.test(lowerSpace) && tipoCancha === 'f11') {
    tipoCancha = 'f11_carriles';
  }

  const promptWantsThirds =
    /\b(?:dividir\s+(?:el\s+campo\s+|la\s+cancha\s+)?en\s+(?:3\s+|tres\s+)?(?:zonas?|tercios)|3\s+zonas\s+t[aá]cticas|tercios\s+del\s+campo)\b/i.test(
      promptText
    );
  const isCleanSurface =
    tipoCancha === 'liso' ||
    tipoCancha === 'liso_pasillos_h' ||
    tipoCancha === 'liso_pasillos_v' ||
    tipoCancha === 'f9_carriles' ||
    lowerSpace.includes('espacio reducido');

  if (/3\s*zonas|tercios/.test(lowerSpace)) {
    dividirEnTercios = true;
  } else if (isCleanSurface && !promptWantsThirds) {
    dividirEnTercios = false;
  }

  return {
    ...scenario,
    tipoCancha,
    dividirEnTercios,
  };
}

/**
 * Gives written prompt text strict priority over residual Quick Tactical Parameters
 * when the prompt explicitly specifies teams, rival counts, or absence of jokers.
 */
function resolvePromptPriorityOverrides(
  cleanPrompt: string,
  fallbackCantidad: string,
  fallbackModalidad: CoachModalityOption,
  fallbackEspacio: string
): {
  cantidadJugadores: string;
  modalidad: CoachModalityOption;
  espacio: string;
} {
  const norm = cleanPrompt
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!norm) {
    return {
      cantidadJugadores: fallbackCantidad,
      modalidad: fallbackModalidad,
      espacio: fallbackEspacio,
    };
  }

  const promptHasExplicitFormat =
    /(?<!\d)\d{1,2}\s*(?:v|vs\.?|contra)\s*\d{1,2}(?!\d)|\bsin\s+comodines?\b|\b0\s+comodines?\b|\b\d{1,2}\s+rivales?\b|\b(?:dos|tres|cuatro|[2-4])\s+equipos\b/.test(
      norm
    );
  const cantidadJugadores = promptHasExplicitFormat
    ? 'Según consigna escrita del entrenador (prioridad absoluta al texto)'
    : fallbackCantidad;

  const modalidad: CoachModalityOption = /\b(?:futbol\s*5|f5|5\s*(?:v|vs\.?)\s*5)\b/.test(norm)
    ? 'Fútbol 5'
    : /\b(?:futbol\s*7|f7|7\s*(?:v|vs\.?)\s*7)\b/.test(norm)
      ? 'Fútbol 7'
      : /\b(?:futbol\s*9|f9|9\s*(?:v|vs\.?)\s*9)\b/.test(norm)
        ? 'Fútbol 9'
        : /\b(?:futbol\s*11|f11|11\s*(?:v|vs\.?)\s*11)\b/.test(norm)
          ? 'Fútbol 11'
          : fallbackModalidad;

  const espacio = /\bcampo\s+liso\b/.test(norm)
    ? 'Campo liso'
    : /\bfutbol\s*9\b.*\bcarriles\b|\bf9\b.*\bcarriles\b/.test(norm)
      ? 'Fútbol 9 (5 Carriles)'
      : /\bmedia\s+cancha\b.*\bcarriles\b/.test(norm)
        ? 'Media Cancha (5 Carriles)'
        : /\bmedia\s+cancha\b/.test(norm)
          ? 'Media cancha'
          : /\bcancha\s+completa\b/.test(norm)
            ? 'Cancha completa'
            : fallbackEspacio;

  return { cantidadJugadores, modalidad, espacio };
}

const AiAssistantPanelInner: React.FC<AiAssistantPanelProps> = ({
  isOpen,
  onClose,
  pitchMode,
  isPitchFlipped = false,
  currentBoardState,
  teamAppearance,
  playerPhotos,
  trainerContextMemory,
  onCaptureBoard,
  onLoadScenario,
  onLoadBoardSnapshot,
  onApplyVoiceTactics,
  onSaveToLibrary,
  onResultGenerated,
  onAnchoredScenarioChange,
  onModalityChange,
  projectResetKey = 0,
  externalProgression,
  externalPromptDraft,
}) => {
  const { account, getIdToken, canUseFeature, consumeFeature, openUpgradeModal } = useAuth();
  const [prompt, setPrompt] = useState('');

  useEffect(() => {
    if (!externalPromptDraft?.text) return;
    setPrompt(externalPromptDraft.text);
  }, [externalPromptDraft]);
  const [showFilters, setShowFilters] = useState(true);
  const [modalidad, setModalidad] = useState<CoachModalityOption>(() =>
    resolveModalityFromPitchMode(pitchMode, DEFAULT_QUICK_TACTICAL_PARAMS.modalidad)
  );
  const [cantidadJugadores, setCantidadJugadores] = useState(
    DEFAULT_QUICK_TACTICAL_PARAMS.cantidadJugadores
  );
  const [espacio, setEspacio] = useState(() => resolveEspacioLabelFromPitchMode(pitchMode));
  const [objetivoTactico, setObjetivoTactico] = useState(
    DEFAULT_QUICK_TACTICAL_PARAMS.objetivoTactico
  );
  const [lineasTrabajo, setLineasTrabajo] = useState(
    DEFAULT_QUICK_TACTICAL_PARAMS.lineasTrabajo
  );
  const [selectedMaterials, setSelectedMaterials] = useState<string[]>([
    ...DEFAULT_QUICK_TACTICAL_PARAMS.selectedMaterials,
  ]);

  const [uploadedImg, setUploadedImg] = useState<{
    base64: string;
    mimeType: string;
    previewUrl: string;
  } | null>(null);
  const [uploadedVideo, setUploadedVideo] = useState<{
    base64?: string;
    frames?: UploadedVideoFrame[];
    mimeType: string;
    previewUrl: string;
    fileName: string;
    sizeMb: string;
    timelineMeta?: VideoTimelineMeta | null;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [isBoardAnalysisRun, setIsBoardAnalysisRun] = useState(false);
  const [cooldownSec, setCooldownSec] = useState<number>(() => {
    const status = checkAiRateLimit();
    return status.allowed ? 0 : Math.ceil(status.retryAfterMs / 1000);
  });
  const [retryStatus, setRetryStatus] = useState<string | null>(null);
  const [generationStage, setGenerationStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GeminiExerciseResponse | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [parsedVoice, setParsedVoice] = useState<ParsedVoiceTactics | null>(null);
  const [showDtRules, setShowDtRules] = useState(false);
  const [dtRules, setDtRules] = useState<string>(() => readStoredDtRules());
  const [, setSavedDtRules] = useState<string>(() => readStoredDtRules());
  const [coachProfile, setCoachProfile] = useState<CoachProfileMemory>(() =>
    readCoachProfileMemory()
  );
  const [showSavePatternInput, setShowSavePatternInput] = useState(false);
  const [patternTitle, setPatternTitle] = useState('');
  const [isCorrectingAi, setIsCorrectingAi] = useState(false);
  const [correctionErrorNote, setCorrectionErrorNote] = useState('');
  const [editingPatternId, setEditingPatternId] = useState<string | null>(null);
  const [editingPatternDraft, setEditingPatternDraft] = useState('');
  const [editingAntiId, setEditingAntiId] = useState<string | null>(null);
  const [editingAntiDraft, setEditingAntiDraft] = useState('');
  const [anchoredScenario, setAnchoredScenario] = useState<AnchoredScenario | null>(() =>
    readAnchoredScenarioFromStorage()
  );
  const [isVariantMode, setIsVariantMode] = useState(false);
  const [variantCount, setVariantCount] = useState(0);
  const [activeScenarioIndex, setActiveScenarioIndex] = useState<number>(0);

  const lastAiSnapshotRef = useRef<BoardState | null>(null);
  const stageTimersRef = useRef<number[]>([]);

  // Unidirectional Boot & Top-Selector Sync: keep Espacio & Modalidad aligned with the active pitchMode
  const lastSyncedPitchModeRef = useRef<PitchMode>(pitchMode);
  useEffect(() => {
    if (lastSyncedPitchModeRef.current === pitchMode) return;
    lastSyncedPitchModeRef.current = pitchMode;
    setEspacio(resolveEspacioLabelFromPitchMode(pitchMode));
    if (pitchMode === 'f9' || pitchMode === 'f9_carriles') {
      setModalidad('Fútbol 9');
    } else if (pitchMode === 'f11' || pitchMode === 'f11_carriles') {
      setModalidad('Fútbol 11');
    }
  }, [pitchMode]);

  useEffect(() => {
    if (projectResetKey <= 0) return;
    const syncedModality = resolveModalityFromPitchMode(
      pitchMode,
      DEFAULT_QUICK_TACTICAL_PARAMS.modalidad
    );
    setModalidad(syncedModality);
    setEspacio(resolveEspacioLabelFromPitchMode(pitchMode));
    setLineasTrabajo(DEFAULT_QUICK_TACTICAL_PARAMS.lineasTrabajo);
    setCantidadJugadores(DEFAULT_QUICK_TACTICAL_PARAMS.cantidadJugadores);
    setObjetivoTactico(DEFAULT_QUICK_TACTICAL_PARAMS.objetivoTactico);
    setSelectedMaterials([...DEFAULT_QUICK_TACTICAL_PARAMS.selectedMaterials]);
    setPrompt('');
    onModalityChange?.(syncedModality);
  }, [projectResetKey, pitchMode, onModalityChange]);

  useEffect(() => {
    if (!externalProgression) return;
    if (externalProgression.response) {
      setResult(externalProgression.response);
      const count = Math.max(0, externalProgression.response.escenarios.length - 1);
      setVariantCount(count);
      setActiveScenarioIndex(0);
    }
    if (externalProgression.anchored) {
      setAnchoredScenario(externalProgression.anchored);
      saveAnchoredScenarioToStorage(externalProgression.anchored);
      setIsVariantMode(true);
    }
  }, [externalProgression]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const requestAbortRef = useRef<AbortController | null>(null);
  const requestLockRef = useRef<boolean>(false);
  const lastVoiceApplyAtRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const videoPreviewUrlRef = useRef<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      const status = checkAiRateLimit();
      if (status.allowed) {
        setCooldownSec(0);
      } else {
        setCooldownSec(Math.ceil(status.retryAfterMs / 1000));
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const showTimedToast = (msg: string) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setSavedToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setSavedToast(null);
      toastTimerRef.current = null;
    }, 2600);
  };

  const hasBoardContent = Boolean(
    currentBoardState &&
      (currentBoardState.equipment.length > 0 ||
        currentBoardState.frames.some((f) => f.jugadores.length > 0))
  );

  const handleAnchorCurrentBoard = () => {
    const activeTitle = result?.escenarios?.[0]?.nombre || result?.titulo || undefined;
    const captured =
      (currentBoardState
        ? captureAnchoredScenarioFromBoard(currentBoardState, {
            title: activeTitle,
            category: objetivoTactico,
            modality: modalidad,
          })
        : null) || anchoredScenario;

    if (!captured) {
      showTimedToast('Carga o dibuja un ejercicio en la pizarra antes de anclarlo como base');
      return;
    }

    setAnchoredScenario(captured);
    saveAnchoredScenarioToStorage(captured);
    onAnchoredScenarioChange?.(captured);
    setIsVariantMode(true);
    setVariantCount(0);
    setActiveScenarioIndex(0);
    setPrompt('');
    showTimedToast(`Base anclada: "${captured.title}"`);
  };

  const handleReleaseAnchoredBase = () => {
    setIsVariantMode(false);
    setActiveScenarioIndex(0);
    showTimedToast('Base liberada — Modo Nuevo Ejercicio');
  };

  const handleStartNewVariant = () => {
    setActiveScenarioIndex(0);
    setPrompt('');
    showTimedToast(`Listo para crear Variante ${variantCount + 1}`);
  };

  const updateCoachProfile = (updater: (prev: CoachProfileMemory) => CoachProfileMemory) => {
    setCoachProfile((prev) => {
      const next = updater(prev);
      saveCoachProfileMemory(next);
      return next;
    });
  };

  const handleSaveModelPattern = () => {
    if (!currentBoardState) {
      showTimedToast('No hay ejercicio en cancha para guardar como patrón');
      return;
    }
    const cleanTitle = patternTitle.trim() || result?.titulo || `Patrón ${coachProfile.patronesModelo.length + 1}`;
    updateCoachProfile((prev) =>
      addModelPatternToProfile(prev, cleanTitle, currentBoardState, modalidad)
    );
    setPatternTitle('');
    setShowSavePatternInput(false);
    showTimedToast(`⭐ Patrón "${cleanTitle}" guardado en Reglas del DT`);
  };

  const handleConfirmAiCorrection = () => {
    if (!currentBoardState) {
      showTimedToast('Ajusta la pizarra antes de confirmar la corrección');
      return;
    }
    const cleanErr =
      correctionErrorNote.trim() || 'Disposición o movimiento incorrecto corregido por el DT';
    updateCoachProfile((prev) =>
      addCorrectedAntipatternToProfile(
        prev,
        cleanErr,
        currentBoardState,
        lastAiSnapshotRef.current
      )
    );
    setCorrectionErrorNote('');
    setIsCorrectingAi(false);
    showTimedToast('✅ Corrección enseñada a la IA (Base anclada intacta)');
  };

  const handleRestoreBaseRules = () => {
    updateCoachProfile((prev) => resetBaseRulesInProfile(prev));
    showTimedToast('10 reglas metodológicas base restauradas');
  };

  const handleLoadScenarioCard = (esc: GeminiScenario, idx: number) => {
    setActiveScenarioIndex(idx);
    if (esc.anchoredVariantLock) {
      onLoadScenario(esc);
      return;
    }

    const prepared: GeminiScenario = {
      ...applySpaceSelectionToScenario(esc, espacio, modalidad, {
        currentPitchMode: pitchMode,
        promptText: prompt,
      }),
      tacticalPrompt: prompt.trim() || esc.tacticalPrompt || undefined,
    };
    onLoadScenario(prepared);

    // Auto-capture the loaded base exercise into anchoredScenario memory
    const compiledBase = compileAiScenarioToBoardState(prepared, {
      activePitchMode: pitchMode,
      isPitchFlipped: Boolean(isPitchFlipped),
      tacticalPrompt: prepared.tacticalPrompt,
      teamAppearance,
      coachProfile,
    });
    lastAiSnapshotRef.current = JSON.parse(JSON.stringify(compiledBase)) as BoardState;
    const captured = captureAnchoredScenarioFromBoard(compiledBase, {
      title: esc.nombre || result?.titulo,
      category: objetivoTactico,
      modality: modalidad,
    });
    if (captured) {
      setAnchoredScenario(captured);
      saveAnchoredScenarioToStorage(captured);
      onAnchoredScenarioChange?.(captured);
    }
  };

  const handleSaveDtRules = () => {
    const clean = sanitizeMultilineText(dtRules, 1500);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(DT_METHODOLOGY_RULES_STORAGE_KEY, clean);
      }
    } catch {
      // Ignore storage quota errors cleanly
    }
    setDtRules(clean);
    setSavedDtRules(clean);
    showTimedToast('Criterio táctico del DT guardado');
  };

  const handleResetDtRules = () => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(
          DT_METHODOLOGY_RULES_STORAGE_KEY,
          DEFAULT_DT_METHODOLOGY_RULES
        );
      }
    } catch {
      // Ignore storage quota errors cleanly
    }
    setDtRules(DEFAULT_DT_METHODOLOGY_RULES);
    setSavedDtRules(DEFAULT_DT_METHODOLOGY_RULES);
    showTimedToast('Ejemplo de criterio táctico restaurado');
  };

  useEffect(() => {
    const prevUrl = previewUrlRef.current;
    const nextUrl = uploadedImg?.previewUrl ?? null;
    if (prevUrl && prevUrl !== nextUrl && prevUrl.startsWith('blob:')) {
      URL.revokeObjectURL(prevUrl);
    }
    previewUrlRef.current = nextUrl;
  }, [uploadedImg]);

  useEffect(() => {
    const prevUrl = videoPreviewUrlRef.current;
    const nextUrl = uploadedVideo?.previewUrl ?? null;
    if (prevUrl && prevUrl !== nextUrl && prevUrl.startsWith('blob:')) {
      URL.revokeObjectURL(prevUrl);
    }
    videoPreviewUrlRef.current = nextUrl;
  }, [uploadedVideo]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      requestAbortRef.current?.abort();
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      stageTimersRef.current.forEach((id) => window.clearTimeout(id));
      stageTimersRef.current = [];
      if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
      if (videoPreviewUrlRef.current && videoPreviewUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(videoPreviewUrlRef.current);
      }
    };
  }, []);

  const syncParsedTokensToForm = (parsed: ParsedVoiceTactics) => {
    setParsedVoice(parsed);
    if (!parsed.hasRecognizedTokens || parsed.isIncrementalEdit) return;
    setModalidad(parsed.modalidadLabel);
    setCantidadJugadores(parsed.cantidadJugadoresLabel);
    setObjetivosFromVoice(parsed);
    if (parsed.materialesLabels.length > 0) {
      setSelectedMaterials(parsed.materialesLabels);
    }
  };

  const setObjetivosFromVoice = (parsed: ParsedVoiceTactics) => {
    setObjetivoTactico(parsed.objetivoTactico);
    if (parsed.espacioLabel) {
      setEspacio(parsed.espacioLabel);
    }
  };

  const handleToggleVoice = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setError('Tu navegador no soporta captura de voz Web Speech API. Puedes escribir el comando y usar el parser.');
      return;
    }

    setError(null);
    const recognition = new SpeechRec();
    recognition.lang = 'es-ES';
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      let combined = '';
      for (let i = 0; i < event.results.length; i++) {
        combined += event.results[i][0].transcript + ' ';
      }
      const trimmed = combined.trim();
      setPrompt(trimmed);
      syncParsedTokensToForm(parseTacticalVoiceCommand(trimmed));
    };

    recognition.onerror = () => {
      setIsListening(false);
    };
    recognition.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    recognition.start();
    setIsListening(true);
  };

  const handleApplyVoiceDirectly = async () => {
    const tokens = parseTacticalVoiceCommand(prompt);
    if (!tokens.rawTranscript) return;
    const now = Date.now();
    if (now - lastVoiceApplyAtRef.current < VOICE_APPLY_COOLDOWN_MS) {
      showTimedToast('Espera un instante antes de volver a aplicar por voz');
      return;
    }
    lastVoiceApplyAtRef.current = now;
    const allowed = await consumeFeature('ia');
    if (!allowed) return;
    syncParsedTokensToForm(tokens);
    onApplyVoiceTactics?.(tokens);
    showTimedToast(
      tokens.isIncrementalEdit
        ? 'Edición incremental aplicada sobre la base actual'
        : 'Parámetros de voz aplicados directamente a la pizarra',
    );
  };

  if (!isOpen) return null;

  const toggleMaterial = (mat: string) => {
    setSelectedMaterials((prev) =>
      prev.includes(mat) ? prev.filter((m) => m !== mat) : [...prev, mat]
    );
  };

  const downscaleImageFile = (file: File): Promise<{
    base64: string;
    mimeType: string;
    previewUrl: string;
  }> =>
    new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      const canvas = document.createElement('canvas');

      const releaseResources = () => {
        URL.revokeObjectURL(objectUrl);
        img.onload = null;
        img.onerror = null;
        img.src = '';
        canvas.width = 0;
        canvas.height = 0;
      };

      img.onload = () => {
        try {
          const MAX_DIM = 1280;
          const scale = Math.min(1, MAX_DIM / Math.max(img.width, img.height));
          const targetW = Math.max(1, Math.round(img.width * scale));
          const targetH = Math.max(1, Math.round(img.height * scale));
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d', { alpha: false });
          if (!ctx) {
            throw new Error('No se pudo procesar la imagen.');
          }
          ctx.fillStyle = '#020617';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);

          const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
          const base64 = dataUrl.split(',')[1] || '';

          canvas.toBlob(
            (blob) => {
              const previewUrl = blob ? URL.createObjectURL(blob) : dataUrl;
              releaseResources();
              resolve({ base64, mimeType: 'image/jpeg', previewUrl });
            },
            'image/jpeg',
            0.84
          );
        } catch (err) {
          releaseResources();
          reject(err);
        }
      };
      img.onerror = () => {
        releaseResources();
        reject(new Error('No se pudo leer la imagen seleccionada.'));
      };
      img.src = objectUrl;
    });

  const readFileAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = typeof reader.result === 'string' ? reader.result : '';
        resolve(res.split(',')[1] || '');
      };
      reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
      reader.readAsDataURL(file);
    });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);

    const lowerName = file.name.toLowerCase();
    const isVideo =
      file.type.startsWith('video/') ||
      lowerName.endsWith('.mp4') ||
      lowerName.endsWith('.webm') ||
      lowerName.endsWith('.mov');

    if (isVideo) {
      const MAX_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB
      if (file.size > MAX_VIDEO_BYTES) {
        setError('El video supera el límite máximo de 25 MB. Recorta o comprime el clip antes de subirlo.');
        return;
      }
      try {
        const mimeType =
          file.type ||
          (lowerName.endsWith('.webm')
            ? 'video/webm'
            : lowerName.endsWith('.mov')
              ? 'video/quicktime'
              : 'video/mp4');
        const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
        setUploadedImg(null);

        const {
          extractDynamicVideoKeyframes,
          LONG_VIDEO_DURATION_THRESHOLD_SEC,
        } = await import('../utils/videoKeyframeExtractor');

        if (file.size > VIDEO_INLINE_MAX_BYTES) {
          const analysis = await extractDynamicVideoKeyframes(file);
          setUploadedVideo({
            frames: analysis.frames,
            mimeType: 'image/jpeg',
            previewUrl: analysis.previewUrl,
            fileName: file.name,
            sizeMb,
            timelineMeta: {
              durationSec: analysis.durationSec,
              keyframeTimestampsSec: analysis.keyframeTimestampsSec,
            },
          });
          showTimedToast(
            `Video analizado (${analysis.durationSec.toFixed(1)}s → ${analysis.frames.length} fotogramas)`
          );
        } else {
          let analysis: Awaited<ReturnType<typeof extractDynamicVideoKeyframes>> | null = null;
          try {
            analysis = await extractDynamicVideoKeyframes(file);
          } catch {
            // Fallback cleanly to inline video when client-side probe cannot seek clip
            analysis = null;
          }

          if (analysis && analysis.durationSec > LONG_VIDEO_DURATION_THRESHOLD_SEC) {
            setUploadedVideo({
              frames: analysis.frames,
              mimeType: 'image/jpeg',
              previewUrl: analysis.previewUrl,
              fileName: file.name,
              sizeMb,
              timelineMeta: {
                durationSec: analysis.durationSec,
                keyframeTimestampsSec: analysis.keyframeTimestampsSec,
              },
            });
            showTimedToast(
              `Video largo (>15s): ${analysis.frames.length} fotogramas equidistantes`
            );
          } else {
            if (analysis?.previewUrl.startsWith('blob:')) {
              URL.revokeObjectURL(analysis.previewUrl);
            }
            const base64 = await readFileAsBase64(file);
            const previewUrl = URL.createObjectURL(file);
            const timelineMeta: VideoTimelineMeta | null = analysis
              ? {
                  durationSec: analysis.durationSec,
                  keyframeTimestampsSec: analysis.keyframeTimestampsSec,
                }
              : null;
            setUploadedVideo({
              base64,
              mimeType,
              previewUrl,
              fileName: file.name,
              sizeMb,
              timelineMeta,
            });
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al procesar el video.');
      }
      return;
    }

    try {
      const compressed = await downscaleImageFile(file);
      setUploadedVideo(null);
      setUploadedImg(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar la imagen.');
    }
  };

  const handleCancelGeneration = () => {
    requestAbortRef.current?.abort(new Error('Consulta cancelada por el entrenador.'));
  };

  const handleGenerate = async (analyzeBoard = false) => {
    if (loading || requestLockRef.current) return;
    setError(null);
    setRetryStatus(null);
    if (!canUseFeature('ia')) {
      openUpgradeModal('ia');
      return;
    }

    const rateStatus = checkAiRateLimit();
    if (!rateStatus.allowed) {
      setCooldownSec(Math.ceil(rateStatus.retryAfterMs / 1000));
      setError(formatRateLimitMessage(rateStatus));
      return;
    }

    requestLockRef.current = true;
    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;

    setLoading(true);
    setGenerationStage('Consultando Reglas del DT...');
    stageTimersRef.current.forEach((id) => window.clearTimeout(id));
    stageTimersRef.current = [
      window.setTimeout(() => setGenerationStage('Calculando posiciones en cancha...'), 1500),
      window.setTimeout(() => setGenerationStage('Sincronizando secuencias...'), 4200),
    ];
    setIsBoardAnalysisRun(analyzeBoard);
    let boardCapture: { base64: string; mimeType: string } | null = null;
    try {
      const idToken = await getIdToken();
      recordAiRequest();
      setCooldownSec(Math.ceil(AI_COOLDOWN_MS / 1000));

      if (analyzeBoard) {
        const cap = await onCaptureBoard();
        boardCapture = { base64: cap.base64, mimeType: cap.mimeType };
      }

      const cleanMemory = sanitizeMultilineText(trainerContextMemory, 600);
      const contextPrefix = cleanMemory
        ? `Contexto del Entrenador: ${cleanMemory}\n`
        : '';

      const cleanPrompt = sanitizeMultilineText(prompt, 2000);
      const cleanObjetivo = sanitizeText(objetivoTactico, 160);
      const cleanCantidad = sanitizeText(cantidadJugadores, 80);
      const cleanDtRules = sanitizeMultilineText(dtRules, 1500);
      const promptOverrides = resolvePromptPriorityOverrides(
        cleanPrompt,
        cleanCantidad,
        modalidad,
        espacio
      );
      if (promptOverrides.modalidad !== modalidad) {
        setModalidad(promptOverrides.modalidad);
        onModalityChange?.(promptOverrides.modalidad);
      }

      const goalSide: 'right' | 'left' = isPitchFlipped ? 'left' : 'right';
      const spaceIsExplicitFullPitch =
        promptOverrides.espacio === 'Cancha completa' ||
        promptOverrides.espacio === 'Fútbol 11 (5 Carriles)' ||
        promptOverrides.espacio === 'Fútbol 9 (5 Carriles)' ||
        promptOverrides.espacio === 'Fútbol 11 (5 Carriles + 3 Zonas)';
      const shouldSendGoalSide =
        !spaceIsExplicitFullPitch &&
        (pitchMode === 'media' ||
          pitchMode === 'media_carriles' ||
          pitchMode === 'area' ||
          promptOverrides.espacio === 'Media cancha' ||
          promptOverrides.espacio === 'Media Cancha (5 Carriles)' ||
          promptOverrides.espacio === 'Media Cancha (4 Carriles)' ||
          promptOverrides.espacio === 'Área + zona de finalización');

      const allowedEquipmentTypes =
        mapMaterialLabelsToEquipmentTypes(selectedMaterials);

      const activeVariantAnchor = isVariantMode ? anchoredScenario : null;
      const isEditingExistingVariant =
        Boolean(activeVariantAnchor) &&
        activeScenarioIndex >= 1 &&
        Boolean(result && activeScenarioIndex < result.escenarios.length);
      const targetVariantNumber = isEditingExistingVariant
        ? activeScenarioIndex
        : variantCount + 1;
      const effectivePrompt = activeVariantAnchor
        ? buildAnchoredVariantPrompt(activeVariantAnchor, targetVariantNumber, cleanPrompt)
        : contextPrefix +
          (cleanPrompt ||
            (analyzeBoard
              ? 'Digitaliza y ordena este boceto táctico de mi pizarra actual y propón una variante progresiva.'
              : cleanObjetivo
                ? `Diseña un ejercicio de ${cleanObjetivo} para ${promptOverrides.modalidad}.`
                : `Diseña un ejercicio táctico para ${promptOverrides.modalidad}.`));

      const variantBoardSnapshot = activeVariantAnchor
        ? buildCompactBoardSnapshot({
            pitchMode: activeVariantAnchor.pitchType,
            isPitchFlipped: activeVariantAnchor.isPitchFlipped,
            showThirdsZones: activeVariantAnchor.showThirdsZones,
            showPlayerNames: false,
            boardMode: 'animation',
            equipment: activeVariantAnchor.equipment,
            frames: activeVariantAnchor.baseSteps,
            activeFrameIndex: 0,
            teamAppearance,
          })
        : null;

      const data = await generateTacticalExercise(
        idToken,
        {
          prompt: effectivePrompt,
          modalidad: promptOverrides.modalidad,
          cantidadJugadores: promptOverrides.cantidadJugadores,
          espacio: promptOverrides.espacio,
          objetivoTactico: cleanObjetivo,
          lineasTrabajo,
          materialesDisponibles: selectedMaterials.join(', '),
          coachMethodologyRules: serializeCoachProfileForPrompt(coachProfile, cleanDtRules, {
            promptText: cleanPrompt,
            activePitchMode: activeVariantAnchor ? activeVariantAnchor.pitchType : pitchMode,
            isPitchFlipped: activeVariantAnchor
              ? activeVariantAnchor.isPitchFlipped
              : Boolean(isPitchFlipped),
          }),
          allowedEquipmentTypes,
          pitchModeActual: activeVariantAnchor ? activeVariantAnchor.pitchType : pitchMode,
          isPitchFlipped: activeVariantAnchor
            ? activeVariantAnchor.isPitchFlipped
            : Boolean(isPitchFlipped),
          ...(variantBoardSnapshot
            ? { baseBoardSnapshot: variantBoardSnapshot }
            : currentBoardState &&
                (currentBoardState.equipment.length > 0 ||
                  currentBoardState.frames.some((f) => f.jugadores.length > 0)) &&
                (isIncrementalEditPrompt(cleanPrompt) || /mantener|base/i.test(cleanPrompt))
              ? { baseBoardSnapshot: buildCompactBoardSnapshot(currentBoardState) }
              : {}),
          ...(shouldSendGoalSide ? { goalSide } : {}),
          uploadedImage: uploadedImg
            ? { base64: uploadedImg.base64, mimeType: uploadedImg.mimeType }
            : null,
          uploadedVideo: uploadedVideo?.base64
            ? {
                base64: uploadedVideo.base64,
                mimeType: uploadedVideo.mimeType,
                fileName: uploadedVideo.fileName,
              }
            : null,
          uploadedVideoFrames: uploadedVideo?.frames ?? null,
          videoTimelineMeta: uploadedVideo?.timelineMeta ?? null,
          boardCapture,
          onRetry: (attempt, maxAttempts, delayMs) => {
            setRetryStatus(
              `Servidor ocupado. Reintentando (${attempt}/${maxAttempts}) en ${Math.ceil(delayMs / 1000)}s...`
            );
          },
        },
        controller.signal
      );

      setRetryStatus(null);
      setGenerationStage('Sincronizando secuencias...');
      if (activeVariantAnchor) {
        // If the variant prompt explicitly requests a deterministic rondo/multizone geometric
        // mutation (e.g. "2 rondos" -> "6 rondos"), compile it directly via rondoEngine.ts so
        // scenarios[1] updates in-place with all real frames, cones, and pitchMode (e.g. Campo Liso).
        let precomputedVariant: GeminiScenario | undefined;
        const variantRondoSpec = parseRondoRequest(cleanPrompt);
        if (variantRondoSpec) {
          const rawCandidate = data.escenarios[0] ?? {
            nombre: `Variante 1: ${cleanPrompt || activeVariantAnchor.title}`,
            descripcion: cleanPrompt || `Variante sobre ${activeVariantAnchor.title}`,
            tipoCancha: activeVariantAnchor.pitchType,
            materialesEnCancha: [],
            fotogramas: [],
          };
          const compiledRondoBoard = compileAiScenarioToBoardState(
            {
              ...rawCandidate,
              tipoCancha: activeVariantAnchor.pitchType,
              tacticalPrompt: cleanPrompt,
              anchoredVariantLock: false,
            },
            {
              activePitchMode: activeVariantAnchor.pitchType,
              isPitchFlipped: activeVariantAnchor.isPitchFlipped,
              tacticalPrompt: cleanPrompt,
              teamAppearance,
              coachProfile,
            }
          );
          const rawName = (rawCandidate.nombre || cleanPrompt || activeVariantAnchor.title).trim();
          const variantTitle = /^variante\b/i.test(rawName) ? rawName : `Variante: ${rawName}`;
          precomputedVariant = boardStateToLockedGeminiScenario(compiledRondoBoard, {
            nombre: variantTitle,
            descripcion: rawCandidate.descripcion?.trim() || cleanPrompt || `Variante sobre ${activeVariantAnchor.title}`,
            tacticalPrompt: cleanPrompt,
          });
        }

        const stackedResult = upsertVariantInExerciseResponse(
          result,
          data,
          activeVariantAnchor,
          1,
          cleanPrompt,
          precomputedVariant
        );
        setResult(stackedResult);
        setVariantCount(1);
        setActiveScenarioIndex(1);
        const generatedScenario = stackedResult.escenarios[1];
        if (generatedScenario) {
          lastAiSnapshotRef.current = compileAiScenarioToBoardState(generatedScenario, {
            activePitchMode: activeVariantAnchor.pitchType,
            isPitchFlipped: Boolean(activeVariantAnchor.isPitchFlipped),
            tacticalPrompt: cleanPrompt || undefined,
            teamAppearance,
            coachProfile,
          });
        }
        onResultGenerated?.(stackedResult);
        showTimedToast('Variante actualizada sobre la Base Anclada (2 escenarios únicos)');
      } else {
        const mappedScenarios = data.escenarios.map((esc, idx) => ({
          ...applySpaceSelectionToScenario(esc, promptOverrides.espacio, promptOverrides.modalidad, {
            currentPitchMode: pitchMode,
            promptText: idx === 0 ? cleanPrompt || prompt : `${esc.nombre || ''} ${esc.descripcion || ''}`.trim() || cleanPrompt || prompt,
          }),
          tacticalPrompt:
            idx === 0
              ? cleanPrompt || prompt.trim() || esc.tacticalPrompt || undefined
              : `${esc.nombre || ''} ${esc.descripcion || ''}`.trim() || esc.tacticalPrompt || undefined,
        }));

        let baseCompiled: BoardState | null = null;
        if (mappedScenarios[0]) {
          baseCompiled = compileAiScenarioToBoardState(mappedScenarios[0], {
            activePitchMode: pitchMode,
            isPitchFlipped: Boolean(isPitchFlipped),
            tacticalPrompt: mappedScenarios[0].tacticalPrompt,
            teamAppearance,
            coachProfile,
          });
        }

        const processedScenarios = mappedScenarios.map((esc, idx) => {
          if (idx === 1 && mappedScenarios[0] && baseCompiled) {
            return ensureDistinctUnlockedVariant(mappedScenarios[0], esc, baseCompiled, {
              activePitchMode: pitchMode,
              isPitchFlipped: Boolean(isPitchFlipped),
              teamAppearance,
              coachProfile,
            });
          }
          return esc;
        });

        const processedResult: GeminiExerciseResponse = {
          ...data,
          escenarios: processedScenarios,
        };
        setResult(processedResult);
        setActiveScenarioIndex(0);
        if (baseCompiled) {
          lastAiSnapshotRef.current = baseCompiled;
        }
        onResultGenerated?.(processedResult);
        if (uploadedVideo && processedScenarios.length > 0) {
          onLoadScenario(processedScenarios[0]);
          showTimedToast('Secuencia del video cargada automáticamente en el Timeline');
        }
      }
    } catch (err) {
      setRetryStatus(null);
      if (err instanceof QuotaExceededError) {
        openUpgradeModal(err.feature);
        return;
      }
      const activeRouting = resolveClientAiModel({
        hasImage: Boolean(uploadedImg),
        hasVideo: Boolean(uploadedVideo),
        hasBoardCapture: analyzeBoard,
        prompt,
      });
      setError(
        err instanceof Error
          ? err.message
          : `Ocurrió un error al consultar ${activeRouting.modelId}.`
      );
    } finally {
      boardCapture = null;
      requestLockRef.current = false;
      stageTimersRef.current.forEach((id) => window.clearTimeout(id));
      stageTimersRef.current = [];
      if (requestAbortRef.current === controller) {
        requestAbortRef.current = null;
      }
      setLoading(false);
      setGenerationStage(null);
      setIsBoardAnalysisRun(false);
    }
  };

  const handleSaveScenario = async (scenario: GeminiScenario) => {
    if (!result) return;
    const saved = await onSaveToLibrary(result, scenario);
    if (saved !== false) {
      showTimedToast(`"${scenario.nombre}" guardado en Biblioteca`);
    }
  };

  const isPro = account?.plan === 'pro';
  const iaUsed = account?.usage.iaCount ?? 0;

  const activeModelRouting = resolveClientAiModel({
    hasImage: Boolean(uploadedImg),
    hasVideo: Boolean(uploadedVideo),
    hasBoardCapture: Boolean(loading && isBoardAnalysisRun),
    prompt,
  });
  const isVisionBadge =
    activeModelRouting.mode === 'vision' ||
    (result?.modelUsed === GEMINI_VISION_MODEL_ID && isBoardAnalysisRun);
  const modelBadgeText = isVisionBadge
    ? `${GEMINI_VISION_MODEL_ID} • Visión Táctica`
    : activeModelRouting.badgeLabel;

  return (
    <aside
      data-tour-step="5"
      className="fixed inset-y-0 right-0 lg:static z-40 w-full sm:w-[390px] lg:w-[370px] xl:w-[410px] shrink-0 bg-slate-900 border-l border-slate-800 flex flex-col h-full shadow-2xl"
    >
      {/* Header */}
      <div className="shrink-0 px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/70">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white leading-tight">
              Asistente Metodológico
            </h2>
            <p
              className={`text-[11px] font-medium truncate max-w-[230px] ${
                isVisionBadge ? 'text-sky-400' : 'text-emerald-400'
              }`}
              title={
                result?.usedFallback
                  ? `Última respuesta con fallback automático (${result.modelUsed})`
                  : modelBadgeText
              }
            >
              {modelBadgeText}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {isPro ? (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[11px] font-black">
              <Crown className="w-3.5 h-3.5" /> PRO
            </span>
          ) : (
            <button
              type="button"
              onClick={() => openUpgradeModal('ia')}
              title="Cupo gratuito de IA + Voz"
              className="min-h-[32px] px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 text-[11px] font-bold touch-manipulation"
            >
              IA: {Math.min(iaUsed, FREE_PLAN_LIMITS.ia)}/{FREE_PLAN_LIMITS.ia}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel de Asistente Metodológico IA"
            className="min-w-[36px] min-h-[36px] p-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 flex items-center justify-center touch-manipulation"
            title="Cerrar panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-3">

        {/* Intelligent Voice Command Module (Directive 7) */}
        <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-200 flex items-center gap-1.5">
              <Mic className={`w-3.5 h-3.5 ${isListening ? 'text-rose-400 animate-pulse' : 'text-emerald-400'}`} />
              Entrada de Voz Inteligente
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleVoice}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border flex items-center gap-1 transition-all ${
                  isListening
                    ? 'bg-rose-600 border-rose-400 text-white animate-pulse'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                }`}
              >
                {isListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>{isListening ? 'Detener' : 'Dictar'}</span>
              </button>
              {onApplyVoiceTactics && (parsedVoice?.hasRecognizedTokens || prompt.trim().length > 4) && (
                <button
                  type="button"
                  onClick={handleApplyVoiceDirectly}
                  title="Mapear tokens detectados directamente a la pizarra sin intervención manual"
                  className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1"
                >
                  <Wand2 className="w-3 h-3" />
                  <span>Aplicar</span>
                </button>
              )}
            </div>
          </div>
          {parsedVoice && parsedVoice.hasRecognizedTokens && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              <span className="px-1.5 py-0.5 rounded bg-emerald-950/70 border border-emerald-700/50 text-[10px] text-emerald-300 font-semibold">
                {parsedVoice.modalidadLabel}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-sky-950/70 border border-sky-700/50 text-[10px] text-sky-300 font-semibold">
                {parsedVoice.cantidadJugadoresLabel}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] text-slate-300">
                {parsedVoice.espacioLabel}
              </span>
              {parsedVoice.reglasDeProvocacion.map((r, i) => (
                <span
                  key={i}
                  className="px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-700/50 text-[10px] text-amber-300"
                >
                  {r}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Libreta Metodológica del DT ("Entrenar a mi IA" — 10 Reglas Base + ⭐ + 👎) */}
        <div className="bg-slate-950/65 border border-slate-800 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowDtRules((v) => !v)}
            className="w-full min-h-[42px] px-3 py-2 flex items-center justify-between gap-2 text-xs font-bold text-slate-200 hover:bg-slate-800/40 touch-manipulation"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <span className="shrink-0">🧠 Reglas del DT</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border truncate ${
                  coachProfile.enabled
                    ? 'bg-emerald-950/70 border-emerald-700/60 text-emerald-300'
                    : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}
              >
                {coachProfile.enabled
                  ? `Activo • ${coachProfile.reglasBase.filter((r) => r.enabled).length} Base + ${coachProfile.patronesModelo.length} ⭐ • ${coachProfile.antipatronesCorregidos.filter((a) => a.enabled).length} 🚫`
                  : 'Inactivo'}
              </span>
            </span>
            {showDtRules ? (
              <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            )}
          </button>

          {/* Touch-friendly Learning Bar: ⭐ Guardar Patrón Modelo & 👎 No es así / Corregir */}
          <div data-tour-step="5-dt-learning" className="px-2.5 pb-2.5 pt-1 border-t border-slate-800/60 space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setIsCorrectingAi(false);
                  setShowSavePatternInput((v) => !v);
                }}
                disabled={!hasBoardContent}
                className="min-h-[44px] px-2.5 py-1.5 rounded-xl bg-amber-600/20 hover:bg-amber-600/35 disabled:opacity-40 border border-amber-500/50 text-amber-200 text-[11px] font-bold flex items-center justify-center gap-1.5 touch-manipulation"
              >
                <Star className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate">⭐ Guardar Patrón</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSavePatternInput(false);
                  setIsCorrectingAi((v) => !v);
                }}
                disabled={!hasBoardContent}
                className={`min-h-[44px] px-2.5 py-1.5 rounded-xl disabled:opacity-40 border text-[11px] font-bold flex items-center justify-center gap-1.5 touch-manipulation transition-colors ${
                  isCorrectingAi
                    ? 'bg-rose-600/35 border-rose-400 text-rose-100'
                    : 'bg-slate-800/90 hover:bg-rose-950/60 border-slate-700 hover:border-rose-500/60 text-slate-200 hover:text-rose-200'
                }`}
              >
                <ThumbsDown className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span className="truncate">👎 No es así / Corregir</span>
              </button>
            </div>

            {showSavePatternInput && (
              <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/50 space-y-2">
                <p className="text-[11px] font-bold text-amber-200">
                  ⭐ Guardar disposición actual como Patrón Modelo
                </p>
                <input
                  type="text"
                  value={patternTitle}
                  onChange={(e) => setPatternTitle(e.target.value)}
                  maxLength={80}
                  placeholder="Título breve (ej: Salida 3+2 con comodines altos)"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
                />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={handleSaveModelPattern}
                    className="flex-1 min-h-[40px] px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1 touch-manipulation"
                  >
                    <Check className="w-3.5 h-3.5" /> Guardar Patrón
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSavePatternInput(false)}
                    className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold touch-manipulation"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            {isCorrectingAi && (
              <div className="p-2.5 rounded-xl bg-rose-950/45 border border-rose-500/60 space-y-2">
                <p className="text-[11px] font-bold text-rose-200 leading-snug">
                  👎 ¿Qué hizo mal la IA? Mueve fichas, comodines o arcos en la pizarra (tu Base Anclada 🔒 sigue intacta) y confirma para enseñarle:
                </p>
                <input
                  type="text"
                  value={correctionErrorNote}
                  onChange={(e) => setCorrectionErrorNote(e.target.value)}
                  maxLength={160}
                  placeholder="Ej: Movió a los amarillos sin pedirlo / puso arco al revés..."
                  className="w-full bg-slate-950 border border-rose-500/50 rounded-lg px-2.5 py-2 text-xs text-white"
                />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={handleConfirmAiCorrection}
                    className="flex-1 min-h-[44px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 touch-manipulation"
                  >
                    <Check className="w-4 h-4" />
                    <span>✅ Confirmar Corrección y Enseñar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCorrectingAi(false)}
                    className="min-h-[44px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold touch-manipulation"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>

          {showDtRules && (
            <div className="px-3 pb-3 pt-2 border-t border-slate-800/80 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={coachProfile.enabled}
                    onChange={(e) =>
                      updateCoachProfile((prev) => ({ ...prev, enabled: e.target.checked }))
                    }
                    className="accent-emerald-500 w-3.5 h-3.5"
                  />
                  <span>Inyectar memoria del DT en cada consulta IA</span>
                </label>
                <button
                  type="button"
                  onClick={handleRestoreBaseRules}
                  title="Restaurar las 10 reglas metodológicas base"
                  className="min-h-[30px] px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-[10px] font-bold flex items-center gap-1 touch-manipulation"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Restaurar reglas base</span>
                </button>
              </div>

              {/* 10 Reglas Base editables y activables */}
              <div className="space-y-1.5 max-h-52 overflow-y-auto custom-scrollbar pr-0.5">
                {coachProfile.reglasBase.map((rule, rIdx) => (
                  <div
                    key={rule.id}
                    className={`p-2 rounded-lg border text-[11px] space-y-1 ${
                      rule.enabled
                        ? 'bg-slate-900/90 border-slate-700/80'
                        : 'bg-slate-950/60 border-slate-800 opacity-60'
                    }`}
                  >
                    <label className="flex items-center gap-1.5 font-bold text-emerald-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={(e) =>
                          updateCoachProfile((prev) => ({
                            ...prev,
                            reglasBase: prev.reglasBase.map((r) =>
                              r.id === rule.id ? { ...r, enabled: e.target.checked } : r
                            ),
                          }))
                        }
                        className="accent-emerald-500 w-3.5 h-3.5 shrink-0"
                      />
                      <span>
                        {rIdx + 1}. {rule.title}
                      </span>
                    </label>
                    <input
                      type="text"
                      value={rule.text}
                      onChange={(e) =>
                        updateCoachProfile((prev) => ({
                          ...prev,
                          reglasBase: prev.reglasBase.map((r) =>
                            r.id === rule.id ? { ...r, text: e.target.value } : r
                          ),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded px-2 py-1 text-[10px] text-slate-200 focus:outline-none"
                    />
                  </div>
                ))}
              </div>

              {/* Patrones Modelo ⭐ */}
              {coachProfile.patronesModelo.length > 0 && (
                <div className="space-y-1">
                  <h5 className="text-[10px] uppercase tracking-wider font-bold text-amber-300">
                    ⭐ Patrones Modelo ({coachProfile.patronesModelo.length})
                  </h5>
                  {coachProfile.patronesModelo.map((pat) => (
                    <div
                      key={pat.id}
                      className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg bg-slate-900 border border-amber-500/30 text-[11px]"
                    >
                      {editingPatternId === pat.id ? (
                        <div className="flex-1 flex items-center gap-1 min-w-0">
                          <input
                            type="text"
                            value={editingPatternDraft}
                            onChange={(e) => setEditingPatternDraft(e.target.value)}
                            maxLength={80}
                            className="flex-1 min-w-0 bg-slate-950 border border-amber-500/60 rounded px-1.5 py-0.5 text-[11px] text-white"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              updateCoachProfile((prev) =>
                                updateModelPatternTitleInProfile(prev, pat.id, editingPatternDraft)
                              );
                              setEditingPatternId(null);
                              showTimedToast('Patrón actualizado');
                            }}
                            aria-label="Guardar título del patrón"
                            className="p-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white shrink-0"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPatternId(null)}
                            aria-label="Cancelar edición"
                            className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <span className="truncate font-semibold text-amber-100">{pat.title}</span>
                          <div className="flex items-center gap-1 shrink-0">
                            {pat.boardSnapshot && onLoadBoardSnapshot && (
                              <button
                                type="button"
                                onClick={() => onLoadBoardSnapshot(pat.boardSnapshot!, pat.title)}
                                className="px-2 py-0.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[10px] font-bold touch-manipulation"
                              >
                                Cargar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPatternId(pat.id);
                                setEditingPatternDraft(pat.title);
                              }}
                              aria-label={`Editar patrón ${pat.title}`}
                              title="Editar título"
                              className="p-1 rounded bg-slate-800 hover:bg-amber-950 text-slate-400 hover:text-amber-300 touch-manipulation"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateCoachProfile((prev) => ({
                                  ...prev,
                                  patronesModelo: prev.patronesModelo.filter((p) => p.id !== pat.id),
                                }))
                              }
                              aria-label={`Eliminar patrón ${pat.title}`}
                              className="p-1 rounded bg-slate-800 hover:bg-red-950 text-slate-400 hover:text-red-300 touch-manipulation"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Antipatrones Corregidos 🚫 */}
              {coachProfile.antipatronesCorregidos.length > 0 && (
                <div className="space-y-1">
                  <h5 className="text-[10px] uppercase tracking-wider font-bold text-rose-300">
                    🚫 Prohibiciones Aprendidas ({coachProfile.antipatronesCorregidos.length})
                  </h5>
                  {coachProfile.antipatronesCorregidos.map((anti) => (
                    <div
                      key={anti.id}
                      className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg bg-slate-900 border border-rose-500/30 text-[10px]"
                    >
                      {editingAntiId === anti.id ? (
                        <div className="flex-1 flex items-center gap-1 min-w-0">
                          <input
                            type="text"
                            value={editingAntiDraft}
                            onChange={(e) => setEditingAntiDraft(e.target.value)}
                            maxLength={160}
                            className="flex-1 min-w-0 bg-slate-950 border border-rose-500/60 rounded px-1.5 py-0.5 text-[10px] text-white"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              updateCoachProfile((prev) =>
                                updateAntipatternInProfile(prev, anti.id, editingAntiDraft)
                              );
                              setEditingAntiId(null);
                              showTimedToast('Prohibición actualizada');
                            }}
                            aria-label="Guardar prohibición"
                            className="p-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white shrink-0"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingAntiId(null)}
                            aria-label="Cancelar edición"
                            className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <label className="flex items-center gap-1.5 min-w-0 cursor-pointer text-rose-100">
                            <input
                              type="checkbox"
                              checked={anti.enabled}
                              onChange={(e) =>
                                updateCoachProfile((prev) => ({
                                  ...prev,
                                  antipatronesCorregidos: prev.antipatronesCorregidos.map((a) =>
                                    a.id === anti.id ? { ...a, enabled: e.target.checked } : a
                                  ),
                                }))
                              }
                              className="accent-rose-500 w-3 h-3 shrink-0"
                            />
                            <span className="truncate">{anti.errorDetectado}</span>
                          </label>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAntiId(anti.id);
                                setEditingAntiDraft(anti.errorDetectado);
                              }}
                              aria-label={`Editar prohibición ${anti.errorDetectado}`}
                              title="Editar prohibición"
                              className="p-1 rounded bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-200 shrink-0 touch-manipulation"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateCoachProfile((prev) => ({
                                  ...prev,
                                  antipatronesCorregidos: prev.antipatronesCorregidos.filter(
                                    (a) => a.id !== anti.id
                                  ),
                                }))
                              }
                              aria-label={`Eliminar prohibición ${anti.errorDetectado}`}
                              className="p-1 rounded bg-slate-800 hover:bg-red-950 text-slate-400 hover:text-red-300 shrink-0 touch-manipulation"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Notas adicionales libres del DT */}
              <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                <span className="block text-[10px] uppercase tracking-wider font-bold text-slate-400">
                  Notas tácticas adicionales (opcional)
                </span>
                <textarea
                  value={dtRules}
                  onChange={(e) => setDtRules(e.target.value)}
                  rows={2}
                  maxLength={1500}
                  placeholder="Ej: Priorizar salidas de 3+2 con laterales interiores..."
                  className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 focus:outline-none rounded-lg p-2 text-[11px] text-slate-100 placeholder:text-slate-500 resize-y"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveDtRules}
                    className="flex-1 min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 touch-manipulation"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Guardar notas</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetDtRules}
                    title="Restaurar ejemplo de notas"
                    className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-[11px] font-semibold flex items-center justify-center gap-1 touch-manipulation"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Ejemplo</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Quick Structured Selectors */}
        <div className="bg-slate-950/60 border border-slate-800 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className="w-full px-3 py-2 flex items-center justify-between text-xs font-bold text-slate-200 hover:bg-slate-800/40"
          >
            <span>Parámetros Tácticos Rápidos</span>
            {showFilters ? (
              <ChevronUp className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            )}
          </button>

          {showFilters && (
            <div className="px-3 pb-3 space-y-2.5 border-t border-slate-800/80 pt-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                    Modalidad
                  </label>
                  <select
                    value={modalidad}
                    onChange={(e) => {
                      const nextMod = e.target.value as CoachModalityOption;
                      setModalidad(nextMod);
                      onModalityChange?.(nextMod);
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                  >
                    <option value="Fútbol 11">Fútbol 11</option>
                    <option value="Fútbol 9">Fútbol 9</option>
                    <option value="Fútbol 7">Fútbol 7</option>
                    <option value="Fútbol 5">Fútbol 5</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                    Jugadores
                  </label>
                  <input
                    type="text"
                    value={cantidadJugadores}
                    onChange={(e) => setCantidadJugadores(e.target.value)}
                    placeholder="Ej: 8v8, 6v4..."
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                    Espacio
                  </label>
                  <select
                    value={espacio}
                    onChange={(e) => {
                      const nextSpace = e.target.value;
                      setEspacio(nextSpace);
                      if (/f[uú]tbol\s*9/i.test(nextSpace)) {
                        setModalidad('Fútbol 9');
                        onModalityChange?.('Fútbol 9');
                      } else if (/f[uú]tbol\s*11/i.test(nextSpace)) {
                        setModalidad('Fútbol 11');
                        onModalityChange?.('Fútbol 11');
                      }
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                  >
                    <option value="Cancha completa">Cancha completa</option>
                    <option value="Fútbol 11 (5 Carriles)">Fútbol 11 (5 Carriles)</option>
                    <option value="Fútbol 9 (5 Carriles)">Fútbol 9 (5 Carriles)</option>
                    <option value="Media cancha">Media cancha</option>
                    <option value="Media Cancha (5 Carriles)">Media Cancha (5 Carriles)</option>
                    <option value="3/4 de cancha">3/4 de cancha</option>
                    <option value="3 Zonas Tácticas (Tercios)">3 Zonas Tácticas (Tercios)</option>
                    <option value="Fútbol 11 (5 Carriles + 3 Zonas)">Fútbol 11 (5 Carriles + 3 Zonas)</option>
                    <option value="Espacio reducido (30x25m)">Espacio reducido</option>
                    <option value="Campo liso">Campo liso</option>
                    <option value="Campo liso - Pasillos horizontales">Campo liso - Pasillos horizontales</option>
                    <option value="Campo liso - Pasillos verticales">Campo liso - Pasillos verticales</option>
                    <option value="Área + zona de finalización">Área y frontal</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                    Líneas a trabajar
                  </label>
                  <select
                    value={lineasTrabajo}
                    onChange={(e) => setLineasTrabajo(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                  >
                    <option value="Todo el equipo">Todo el equipo</option>
                    <option value="Arquero + Línea Defensiva">Arquero + Defensa</option>
                    <option value="Defensa + Mediocampo">Defensa + Mediocampo</option>
                    <option value="Mediocampo + Delantera">Medios + Delanteros</option>
                    <option value="Ataque vs Defensa">Ataque vs Defensa</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                  Objetivo Táctico
                </label>
                <input
                  type="text"
                  value={objetivoTactico}
                  onChange={(e) => setObjetivoTactico(e.target.value)}
                  placeholder="Ej: Presión alta, basculación, 3er hombre..."
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                  Materiales disponibles
                </label>
                <div className="flex flex-wrap gap-1">
                  {QUICK_MATERIAL_LABELS.map((mat) => {
                    const active = selectedMaterials.includes(mat);
                    return (
                      <button
                        key={mat}
                        type="button"
                        onClick={() => toggleMaterial(mat)}
                        className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                          active
                            ? 'bg-emerald-600/25 border-emerald-500 text-emerald-300'
                            : 'bg-slate-900 border-slate-700 text-slate-400'
                        }`}
                      >
                        {mat}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] text-slate-400 mt-1">
                  La IA usará exclusivamente los materiales seleccionados.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Prompt Input & Multimodal Attachments */}
        <div data-tour-step="5-prompt" className="space-y-2">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder={
              isVariantMode
                ? 'Describe la variante sobre esta base (puedes crear Variante 1, 2, 3... manteniendo la estructura fija en cancha)...'
                : 'Describe el ejercicio que buscas, reglas especiales, o añade instrucciones sobre la imagen/boceto...'
            }
            className={`w-full bg-slate-950 border focus:outline-none rounded-xl p-2.5 text-xs text-slate-100 placeholder:text-slate-400 resize-none ${
              isVariantMode
                ? 'border-amber-500/70 focus:border-amber-400'
                : 'border-slate-700 focus:border-emerald-500'
            }`}
          />

          {/* Anchored Base Exercise Lock Switch (Tablet & Desktop Touch-Friendly) */}
          <div data-tour-step="6">
            {isVariantMode && anchoredScenario ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-950/60 border border-amber-500/60 text-amber-200">
                  <div className="flex items-center gap-2 min-w-0">
                    <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="text-[11px] font-bold truncate">
                      🔒 Base anclada: {anchoredScenario.title} —{' '}
                      {activeScenarioIndex >= 1
                        ? `Editando Variante ${activeScenarioIndex}`
                        : 'Modo Variante'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleReleaseAnchoredBase}
                    className="shrink-0 min-h-[30px] px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-amber-100 text-[11px] font-bold touch-manipulation"
                  >
                    ✕ Soltar base
                  </button>
                </div>
                {variantCount > 0 && (
                  <button
                    type="button"
                    onClick={handleStartNewVariant}
                    className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 touch-manipulation transition-colors ${
                      activeScenarioIndex === 0
                        ? 'bg-emerald-700/30 border-emerald-500/70 text-emerald-200'
                        : 'bg-slate-800/90 hover:bg-emerald-700/25 border-slate-700 hover:border-emerald-500/60 text-slate-100'
                    }`}
                  >
                    <Plus className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>+ Nueva Variante (Variante {variantCount + 1})</span>
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={handleAnchorCurrentBoard}
                disabled={!hasBoardContent && !anchoredScenario}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-800 disabled:opacity-45 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors touch-manipulation"
              >
                <Unlock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>🔓 Anclar ejercicio actual como Base</span>
              </button>
            )}
          </div>

          {/* Uploaded Image Preview */}
          {uploadedImg && (
            <div className="relative rounded-xl overflow-hidden border border-slate-700 bg-slate-950">
              <img
                src={uploadedImg.previewUrl}
                alt="Vista previa del diagrama táctico adjunto"
                width={360}
                height={128}
                decoding="async"
                className="w-full h-32 object-contain"
              />
              <button
                type="button"
                onClick={() => setUploadedImg(null)}
                aria-label="Quitar imagen adjunta"
                className="absolute top-1.5 right-1.5 min-w-[30px] min-h-[30px] p-1 rounded-full bg-slate-900/90 text-slate-200 hover:text-red-400 border border-slate-700 flex items-center justify-center touch-manipulation"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Uploaded Video Mini-Player Preview (Directive 6) */}
          {uploadedVideo && (
            <div className="relative rounded-xl overflow-hidden border border-emerald-500/50 bg-slate-950 p-1.5 space-y-1">
              <video
                src={uploadedVideo.previewUrl}
                controls
                muted
                playsInline
                className="w-full max-h-36 rounded-lg bg-black object-contain"
              />
              <div className="flex items-center justify-between px-1 text-[10px] text-slate-300">
                <span className="truncate font-semibold max-w-[200px]">
                  {uploadedVideo.fileName}
                </span>
                <span className="text-emerald-400 font-mono shrink-0">
                  {uploadedVideo.frames
                    ? `${uploadedVideo.frames.length} fotogramas (${uploadedVideo.sizeMb} MB)`
                    : `${uploadedVideo.sizeMb} MB`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setUploadedVideo(null)}
                aria-label="Quitar video adjunto"
                title="Quitar video"
                className="absolute top-2.5 right-2.5 min-w-[30px] min-h-[30px] p-1 rounded-full bg-slate-900/90 text-slate-200 hover:text-red-400 border border-slate-700 flex items-center justify-center touch-manipulation"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Action Buttons */}
          <div className="grid grid-cols-2 gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={loading}
              className="min-h-[42px] px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <ImagePlus className="w-4 h-4 text-sky-400 shrink-0" />
              <span>Subir Foto / Video</span>
            </button>

            <button
              type="button"
              onClick={() => handleGenerate(true)}
              disabled={loading || cooldownSec > 0}
              className="min-h-[42px] px-2.5 py-2 rounded-xl bg-indigo-600/25 hover:bg-indigo-600/40 disabled:opacity-50 border border-indigo-500/60 text-indigo-200 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Camera className="w-4 h-4 text-indigo-400 shrink-0" />
              <span>Analizar mi dibujo</span>
            </button>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => handleGenerate(false)}
              disabled={loading || cooldownSec > 0}
              className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-700 to-teal-700 hover:from-emerald-600 hover:to-teal-600 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/50 touch-manipulation"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{retryStatus || generationStage || 'Consultando Reglas del DT...'}</span>
                </>
              ) : cooldownSec > 0 ? (
                <>
                  <Clock className="w-4 h-4" />
                  <span>Enfriamiento seguro ({cooldownSec}s)</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Generar Ejercicio con IA</span>
                </>
              )}
            </button>

            {loading && (
              <button
                type="button"
                onClick={handleCancelGeneration}
                aria-label="Cancelar consulta a la IA"
                title="Cancelar consulta"
                className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-red-950/70 hover:bg-red-900 border border-red-500/60 text-red-200 text-xs font-bold flex items-center justify-center gap-1 touch-manipulation"
              >
                <StopCircle className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Error Box */}
        {error && (
          <div className="p-2.5 rounded-xl bg-red-950/60 border border-red-700/70 text-red-200 text-xs">
            {error}
          </div>
        )}

        {/* Saved Toast */}
        {savedToast && (
          <div className="p-2 rounded-xl bg-emerald-950/80 border border-emerald-600 text-emerald-200 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{savedToast}</span>
          </div>
        )}

        {/* Structured AI Output */}
        {result && (
          <div className="space-y-3 pt-2 border-t border-slate-800">
            <div className="bg-slate-950/80 border border-emerald-500/30 rounded-xl p-3 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-extrabold text-emerald-300 leading-snug">
                  {result.titulo}
                </h3>
                <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 text-[10px] font-semibold text-slate-300">
                  <Clock className="w-3 h-3 text-emerald-400" />
                  {result.metodologia.duracionSugerida}
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div>
                  <span className="inline-flex items-center gap-1 font-bold text-slate-200">
                    <Target className="w-3.5 h-3.5 text-sky-400" /> Objetivo Principal:
                  </span>
                  <p className="text-slate-300 mt-0.5 leading-relaxed">
                    {result.metodologia.objetivoPrincipal}
                  </p>
                </div>

                <div>
                  <span className="inline-flex items-center gap-1 font-bold text-slate-200">
                    <ClipboardList className="w-3.5 h-3.5 text-emerald-400" /> Organización:
                  </span>
                  <p className="text-slate-300 mt-0.5 leading-relaxed">
                    {result.metodologia.organizacion}
                  </p>
                </div>

                {result.metodologia.materiales.length > 0 && (
                  <div>
                    <span className="font-bold text-slate-200">Materiales:</span>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {result.metodologia.materiales.map((m, i) => (
                        <span
                          key={i}
                          className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-[11px] text-slate-300"
                        >
                          {m}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {result.metodologia.reglasDeProvocacion.length > 0 && (
                  <div>
                    <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                      <ShieldAlert className="w-3.5 h-3.5" /> Reglas de Provocación:
                    </span>
                    <ul className="list-disc list-inside text-slate-300 mt-0.5 space-y-0.5">
                      {result.metodologia.reglasDeProvocacion.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {result.metodologia.consignasClaves.length > 0 && (
                  <div>
                    <span className="inline-flex items-center gap-1 font-bold text-sky-300">
                      <Lightbulb className="w-3.5 h-3.5" /> Consignas Claves:
                    </span>
                    <ul className="list-disc list-inside text-slate-300 mt-0.5 space-y-0.5">
                      {result.metodologia.consignasClaves.map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={async () => {
                  if (!canUseFeature('pdf')) {
                    openUpgradeModal('pdf');
                    return;
                  }
                  const { exportGeminiResponseToPdf } = await import('../utils/exportPdf');
                  // Compile every scenario through the EXACT same deterministic pipeline as "Cargar en Pizarra"
                  // (including Base Anclada + rondoEngine.ts 6-rondo 6-step frames & real pitchMode)
                  const precompiledBoards = result.escenarios.map((esc) => {
                    const prepared = esc.anchoredVariantLock
                      ? esc
                      : {
                          ...applySpaceSelectionToScenario(esc, espacio, modalidad, {
                            currentPitchMode: pitchMode,
                            promptText: esc.tacticalPrompt || prompt,
                          }),
                          tacticalPrompt: esc.tacticalPrompt || prompt.trim() || undefined,
                        };
                    return compileAiScenarioToBoardState(prepared, {
                      activePitchMode: prepared.tipoCancha || pitchMode,
                      isPitchFlipped: Boolean(isPitchFlipped),
                      tacticalPrompt: prepared.tacticalPrompt,
                      teamAppearance,
                      coachProfile,
                    });
                  });
                  await exportGeminiResponseToPdf(
                    result,
                    teamAppearance,
                    playerPhotos,
                    Boolean(isPitchFlipped),
                    precompiledBoards
                  );
                  await consumeFeature('pdf');
                  showTimedToast('Ficha metodológica PDF descargada');
                }}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/50 text-amber-200 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <FileText className="w-4 h-4 text-amber-400" />
                <span>Exportar Ficha Metodológica PDF</span>
              </button>
            </div>

            {/* Scenarios List */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Escenarios Animables ({result.escenarios.length})
              </h4>
              {result.escenarios.map((esc, idx) => {
                const isActiveCard = isVariantMode && idx === activeScenarioIndex;
                return (
                <div
                  key={idx}
                  className={`bg-slate-950 border rounded-xl p-2.5 space-y-2 transition-colors ${
                    isActiveCard ? 'border-amber-500/80 ring-1 ring-amber-500/30' : 'border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                      <span className="text-xs font-bold text-white leading-snug">{esc.nombre}</span>
                      {isActiveCard && (
                        <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[9px] font-extrabold uppercase">
                          Activa
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 uppercase font-semibold shrink-0">
                      {esc.tipoCancha}
                      {esc.dividirEnTercios ? ' + 3 Zonas' : ''} • {esc.fotogramas.length} pasos
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {esc.descripcion}
                  </p>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleLoadScenarioCard(esc, idx)}
                      className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 touch-manipulation"
                    >
                      <PlayCircle className="w-4 h-4" />
                      <span>Cargar en Pizarra</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveScenario(esc)}
                      aria-label={`Guardar escenario ${esc.nombre} en Biblioteca`}
                      title="Guardar en Biblioteca"
                      className="min-h-[38px] min-w-[38px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1 touch-manipulation"
                    >
                      <BookmarkPlus className="w-4 h-4 text-sky-400" />
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};

export const AiAssistantPanel = React.memo(AiAssistantPanelInner);
AiAssistantPanel.displayName = 'AiAssistantPanel';
