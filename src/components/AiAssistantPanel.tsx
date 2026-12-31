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
  Eye,
} from 'lucide-react';
import {
  BoardState,
  EquipmentType,
  GeminiExerciseResponse,
  GeminiScenario,
  PitchArrow,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchZone,
  TeamAppearance,
} from '../types/tactical';
import {
  GEMINI_VISION_MODEL_ID,
  QuotaExceededError,
  UploadedVideoFrame,
  VideoTimelineMeta,
  buildAnalyzeBoardDefaultPrompt,
  generateTacticalExercise,
  resolveAnalyzeBoardEquipmentFilter,
  resolveBaseBoardSnapshotForAiRequest,
  resolveClientAiModel,
} from '../services/geminiService';
import {
  QUICK_MATERIAL_LABELS,
  compileAiScenarioToBoardState,
  mapMaterialLabelsToEquipmentTypes,
} from '../engine/aiScenarioMapper';
import {
  AnchoredScenario,
  appendVariantToExerciseResponse,
  boardStateToLockedGeminiScenario,
  buildAnchoredVariantPrompt,
  captureAnchoredScenarioFromBoard,
  readAnchoredScenarioFromStorage,
  saveAnchoredScenarioToStorage,
} from '../engine/anchoredScenarioMemory';
import { parseRondoRequest } from '../engine/rondoEngine';
import {
  MIN_PLAYER_SEPARATION,
  computeCleanExteriorAmplitudeSlots,
  computeInwardGoalRotation,
  computeLinearDuelExteriorJokerSlots,
  computeParallelExteriorSlide,
  enforceExteriorClearanceFromConesAndGoals,
  extractReferencePolygon,
  isPointInPolygon,
  promptExplicitlyAddsExtraJokers,
  promptSpecifiesInteriorOnlyJokers,
  resolveInteriorPolygonPositions,
  sanitizeLinearDuelDefenders,
} from '../engine/tacticalValidationLayer';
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

export type ExerciseVariantDomain = 'rondo' | 'ssg' | 'system' | 'duel' | 'drill';

export interface VariantMethodologyContext {
  coachProfile: CoachProfileMemory;
  selectedMaterials: ReadonlyArray<string>;
  modalidad: CoachModalityOption;
  espacio: string;
  objetivoTactico: string;
  dtRulesText?: string;
  basePrompt?: string;
  variantCycleIndex?: number;
}

interface VariantConstraints {
  allowedEquipment: Set<EquipmentType>;
  forbidJokers: boolean;
  forbidMiniGoals: boolean;
  forbidExtraRivals: boolean;
}

function extractVariantConstraints(
  ctx?: VariantMethodologyContext
): VariantConstraints {
  const allowedEquipment = new Set<EquipmentType>(
    ctx
      ? mapMaterialLabelsToEquipmentTypes([...ctx.selectedMaterials])
      : ['cono', 'plato', 'pelota', 'arco']
  );

  const prohibitionCorpus = [
    ...(ctx?.coachProfile?.antipatronesCorregidos ?? [])
      .filter((a) => a.enabled)
      .map((a) => `${a.errorDetectado} ${a.reglaEvitar}`),
    ...(ctx?.coachProfile?.reglasBase ?? [])
      .filter((r) => r.enabled)
      .map((r) => `${r.title} ${r.text}`),
    ctx?.dtRulesText || '',
  ]
    .join(' ')
    .toLowerCase();

  const forbidJokers =
    /\b(sin\s+comod[ií]n|sin\s+comodines|0\s+comodines|no\s+(?:usar|agregar|poner|incluir)\s+comodines?)\b/i.test(
      prohibitionCorpus
    );
  const forbidMiniGoals =
    !allowedEquipment.has('arco') ||
    /\b(sin\s+arcos?|sin\s+porter[ií]as?|no\s+(?:usar|agregar|poner)\s+arcos?)\b/i.test(
      prohibitionCorpus
    );
  const forbidExtraRivals =
    /\b(no\s+(?:agregar|sumar|rellenar)\s+rivales|sin\s+rivales\s+extra|no\s+rellenar\s+equipo\s*b)\b/i.test(
      prohibitionCorpus
    );

  return {
    allowedEquipment,
    forbidJokers,
    forbidMiniGoals,
    forbidExtraRivals,
  };
}

export function detectExerciseVariantDomain(
  corpusText: string,
  baseBoard: BoardState
): ExerciseVariantDomain {
  const norm = corpusText.toLowerCase();
  const firstPlayers = baseBoard.frames[0]?.jugadores ?? [];
  const teamACount = firstPlayers.filter((p) => p.equipo === 'A').length;
  const teamBCount = firstPlayers.filter((p) => p.equipo === 'B').length;

  if (
    /\b(rondo|posesi[oó]n|conservaci[oó]n|4\s*v\s*1|4\s*v\s*2|5\s*v\s*2|6\s*v\s*2|3\s+rect[aá]ngulos|cuadrantes|grilla|cuadr[ií]cula|emparrillado)\b/i.test(
      norm
    ) ||
    /(?<!\d)[2-6]\s*[x×]\s*[2-6](?!\d)/.test(norm)
  ) {
    return 'rondo';
  }
  if (
    /\b(1-[345]-\d|4-3-3|4-4-2|4-2-3-1|3-5-2|3-4-3|3-2-3|sistema\s+t[aá]ctico|salida\s+de\s+bal[oó]n|bloque\s+(?:alto|medio|bajo)|basculaci[oó]n)\b/i.test(
      norm
    ) ||
    (teamACount >= 8 && teamBCount >= 7)
  ) {
    return 'system';
  }
  if (/\b(1\s*(?:v|vs\.?)\s*1|2\s*(?:v|vs\.?)\s*1|2\s*(?:v|vs\.?)\s*2|3\s*(?:v|vs\.?)\s*2|duelo)\b/i.test(norm)) {
    return 'duel';
  }
  if (
    /\b(reducido|ssg|espacio\s+reducido|3\s*(?:v|vs\.?)\s*3|4\s*(?:v|vs\.?)\s*4|5\s*(?:v|vs\.?)\s*5|6\s*(?:v|vs\.?)\s*6|7\s*(?:v|vs\.?)\s*7)\b/i.test(
      norm
    )
  ) {
    return 'ssg';
  }
  return 'drill';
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
    if (bf.zonas.length !== cf.zonas.length) return false;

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

function resolveHighContrastJokerColor(players: ReadonlyArray<PitchPlayer>): string {
  const hasYellow = players.some(
    (p) =>
      p.equipo === 'C' ||
      (typeof p.customColor === 'string' && /eab308|facc15/i.test(p.customColor))
  );
  return hasYellow ? '#38bdf8' : '#a3e635';
}

function getNextFreeJokerNumbers(players: ReadonlyArray<PitchPlayer>, count: number): number[] {
  const used = new Set(players.filter((p) => p.equipo === 'neutral').map((p) => p.dorsal));
  const free: number[] = [];
  for (let n = 1; n <= 8 && free.length < count; n++) {
    if (!used.has(n)) free.push(n);
  }
  return free;
}

function getNextFreeTeamDorsal(
  players: ReadonlyArray<PitchPlayer>,
  team: 'A' | 'B',
  maxPlayers: number
): number | null {
  const teamPlayers = players.filter((p) => p.equipo === team);
  if (teamPlayers.length >= maxPlayers) return null;
  const used = new Set(teamPlayers.map((p) => p.dorsal));
  for (let n = 2; n <= maxPlayers; n++) {
    if (!used.has(n)) return n;
  }
  return null;
}

function resolveModalityPlayerCap(modalidad?: CoachModalityOption): number {
  if (modalidad === 'Fútbol 5') return 5;
  if (modalidad === 'Fútbol 7') return 7;
  if (modalidad === 'Fútbol 9') return 9;
  return 11;
}

/**
 * Applies a tangible, domain-aware geometric & tactical progression on top of a deep clone
 * of a compiled Base board (`scenarios[0]`), respecting DT Rules, active materials, surface,
 * and modality so `scenarios[1]` is universally a REAL progression and never a clone.
 */
export function buildProgressedUnlockedVariantBoard(
  baseBoard: BoardState,
  variantTitle: string,
  variantDescription: string,
  methodologyContext?: VariantMethodologyContext
): BoardState {
  const cloned = JSON.parse(JSON.stringify(baseBoard)) as BoardState;
  if (cloned.frames.length === 0) return cloned;

  const constraints = extractVariantConstraints(methodologyContext);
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
  const fullCorpus = `${methodologyContext?.basePrompt || ''} ${methodologyContext?.objetivoTactico || ''} ${cue}`;
  const domain = detectExerciseVariantDomain(fullCorpus, cloned);
  const cycle = Math.max(0, methodologyContext?.variantCycleIndex ?? 0);

  const wantsInteriorJoker =
    /\b(\+\s*1|comod[ií]n\s+(?:interior|central|en\s+el\s+medio|en\s+el\s+centro)|por\s+dentro|apoyo\s+interno|tercer\s+hombre|pivote\s+interior|dentro\s+del\s+rondo|central\s+libre)\b/i.test(
      cue
    );
  const wantsMiniGoals =
    /\b(arco|arcos|porter[ií]a|porter[ií]as|finalizaci[oó]n|gol|remate|transici[oó]n)\b/i.test(
      cue
    );
  const wantsExteriorJokers =
    /\b(comodines\s+exterior(?:es)?|apoyos?\s+exterior(?:es)?|por\s+fuera|bandas?\s+opuestas|amplitud\s+con\s+comodines?)\b/i.test(
      cue
    );
  const existingBaseJokers = firstFrame.jugadores.filter((p) => p.equipo === 'neutral');
  const explicitlyAddsExtraJoker = promptExplicitlyAddsExtraJokers(
    `${variantTitle} ${variantDescription}`
  );
  const interiorOnlyRequested = promptSpecifiesInteriorOnlyJokers(
    `${variantTitle} ${variantDescription}`
  );
  const refPolyForVariant = extractReferencePolygon(cloned.equipment, firstFrame.zonas);
  const explicitInteriorTargetCountMatch = cue.match(
    /\b(dos|tres|cuatro|segundo|segunda|[2-4])\s+(?:comod[ií]n(?:es)?|apoyos?\s+neutral(?:es)?)\b/i
  );
  const requestedInteriorJokerCount = explicitInteriorTargetCountMatch
    ? /^dos|segundo|segunda|2$/i.test(explicitInteriorTargetCountMatch[1])
      ? 2
      : /^tres|3$/i.test(explicitInteriorTargetCountMatch[1])
        ? 3
        : /^cuatro|4$/i.test(explicitInteriorTargetCountMatch[1])
          ? 4
          : 2
    : Math.max(1, existingBaseJokers.length);

  // Helper: Inject 1..N real interior Jokers inside the active zone,
  // OR relocate existing exterior jokers inside so exterior count stays 0 when interior-only is requested.
  const applyInteriorJokerProgression = (): boolean => {
    if (constraints.forbidJokers) return false;
    if (interiorOnlyRequested || (existingBaseJokers.length > 0 && !explicitlyAddsExtraJoker)) {
      const outsideExisting =
        refPolyForVariant.length >= 3
          ? existingBaseJokers.filter((j) => !isPointInPolygon(j, refPolyForVariant))
          : existingBaseJokers;
      if (!wantsInteriorJoker && !interiorOnlyRequested) {
        return false;
      }
      const targetTotalInside = interiorOnlyRequested
        ? Math.max(requestedInteriorJokerCount, existingBaseJokers.length)
        : existingBaseJokers.length;
      const missingCount = Math.max(0, targetTotalInside - existingBaseJokers.length);
      const extraNums = getNextFreeJokerNumbers(firstFrame.jugadores, missingCount);
      const targetColor =
        existingBaseJokers[0]?.customColor || resolveHighContrastJokerColor(firstFrame.jugadores);
      const outsideIds = new Set(outsideExisting.map((j) => j.id));

      cloned.frames = cloned.frames.map((frame, fi) => {
        let nextPlayers = frame.jugadores.map((p, idx) => {
          if (!outsideIds.has(p.id)) return { ...p };
          const ang = (Math.PI * 2 * idx) / Math.max(2, targetTotalInside) + fi * 0.35;
          return {
            ...p,
            x: clampVariantCoord(centerX + Math.cos(ang) * 5.2, Math.max(12, minX + 4), Math.min(88, maxX - 4)),
            y: clampVariantCoord(centerY + Math.sin(ang) * 4.6, Math.max(14, minY + 4), Math.min(86, maxY - 4)),
          };
        });

        extraNums.forEach((jNum, extraIdx) => {
          const ang =
            (Math.PI * 2 * (existingBaseJokers.length + extraIdx)) / Math.max(2, targetTotalInside) +
            fi * 0.35 +
            Math.PI / 3;
          nextPlayers = [
            ...nextPlayers,
            {
              id: `joker-C${jNum}`,
              dorsal: jNum,
              nombre: `Comodín ${jNum}`,
              sigla: `C${jNum}`,
              equipo: 'neutral',
              customColor: targetColor,
              customTextColor: '#0f172a',
              x: clampVariantCoord(centerX + Math.cos(ang) * 5.5, Math.max(12, minX + 4), Math.min(88, maxX - 4)),
              y: clampVariantCoord(centerY + Math.sin(ang) * 4.8, Math.max(14, minY + 4), Math.min(86, maxY - 4)),
            },
          ];
        });

        if (refPolyForVariant.length >= 3) {
          const interiorGroup = nextPlayers.filter(
            (p) => p.equipo === 'neutral' || isPointInPolygon(p, refPolyForVariant)
          );
          const posMap = new Map(interiorGroup.map((p) => [p.id, { x: p.x, y: p.y }]));
          const extObs = nextPlayers
            .filter((p) => !posMap.has(p.id))
            .map((p) => ({ x: p.x, y: p.y }));
          resolveInteriorPolygonPositions(
            interiorGroup.map((p) => p.id),
            posMap,
            refPolyForVariant,
            extObs,
            MIN_PLAYER_SEPARATION,
            2.4
          );
          nextPlayers = nextPlayers.map((p) => {
            const resolved = posMap.get(p.id);
            return resolved ? { ...p, x: resolved.x, y: resolved.y } : p;
          });
        }

        const primaryJoker = nextPlayers.find((p) => p.equipo === 'neutral');
        const teamAPlayers = nextPlayers.filter((p) => p.equipo === 'A');
        const passer = teamAPlayers[fi % Math.max(1, teamAPlayers.length)] ?? nextPlayers[0];
        const originX = frame.pelotas[0]?.x ?? passer?.x ?? centerX;
        const originY = frame.pelotas[0]?.y ?? passer?.y ?? centerY;
        const passIn: PitchArrow | null = primaryJoker
          ? {
              id: `arr-var-int-reloc-${fi + 1}`,
              tipo: 'pase',
              x1: originX,
              y1: originY,
              x2: primaryJoker.x,
              y2: primaryJoker.y,
              color: targetColor,
              trajectory: 'raso',
            }
          : null;
        return {
          ...frame,
          jugadores: nextPlayers,
          flechas: passIn ? [...frame.flechas, passIn] : frame.flechas,
        };
      });
      return true;
    }

    const freeNums = getNextFreeJokerNumbers(firstFrame.jugadores, 1);
    if (freeNums.length === 0) return false;
    const jNum = freeNums[0];
    const jokerColor = resolveHighContrastJokerColor(firstFrame.jugadores);

    cloned.frames = cloned.frames.map((frame, fi) => {
      const dxShift = fi % 2 === 0 ? 3.8 : -3.8;
      const dyShift = fi % 3 === 0 ? -3.2 : 3.2;
      let jx = clampVariantCoord(centerX + dxShift, Math.max(12, minX + 4), Math.min(88, maxX - 4));
      let jy = clampVariantCoord(centerY + dyShift, Math.max(14, minY + 4), Math.min(86, maxY - 4));

      // Keep minimum visual clearance from interior defenders
      for (const p of frame.jugadores) {
        if (Math.hypot(p.x - jx, p.y - jy) < 6.5) {
          jx = clampVariantCoord(jx + (jx >= centerX ? 5.5 : -5.5), 14, 86);
          jy = clampVariantCoord(jy + (jy >= centerY ? 4.5 : -4.5), 14, 86);
        }
      }

      const interiorJoker: PitchPlayer = {
        id: `joker-C${jNum}`,
        dorsal: jNum,
        nombre: `Comodín ${jNum}`,
        sigla: `C${jNum}`,
        equipo: 'neutral',
        customColor: jokerColor,
        customTextColor: '#0f172a',
        x: jx,
        y: jy,
      };

      const teamAPlayers = frame.jugadores.filter((p) => p.equipo === 'A');
      const passer = teamAPlayers[fi % Math.max(1, teamAPlayers.length)] ?? frame.jugadores[0];
      const receiver =
        teamAPlayers[(fi + 2) % Math.max(1, teamAPlayers.length)] ??
        teamAPlayers[teamAPlayers.length - 1] ??
        passer;
      const originX = frame.pelotas[0]?.x ?? passer?.x ?? centerX;
      const originY = frame.pelotas[0]?.y ?? passer?.y ?? centerY;

      const passIn: PitchArrow = {
        id: `arr-var-int-in-${fi + 1}`,
        tipo: 'pase',
        x1: originX,
        y1: originY,
        x2: interiorJoker.x,
        y2: interiorJoker.y,
        color: jokerColor,
        trajectory: 'raso',
      };
      const passOut: PitchArrow | null =
        receiver && Math.hypot(receiver.x - interiorJoker.x, receiver.y - interiorJoker.y) > 4
          ? {
              id: `arr-var-int-out-${fi + 1}`,
              tipo: 'pase',
              x1: interiorJoker.x,
              y1: interiorJoker.y,
              x2: receiver.x,
              y2: receiver.y,
              color: '#facc15',
              trajectory: 'raso',
            }
          : null;

      return {
        ...frame,
        jugadores: [...frame.jugadores, interiorJoker],
        flechas: passOut ? [...frame.flechas, passIn, passOut] : [...frame.flechas, passIn],
      };
    });
    return true;
  };

  // Helper: Inject 2 portable mini-goals + finishing transition (ONLY if 'Arcos móviles' enabled)
  const applyMiniGoalsProgression = (): boolean => {
    if (constraints.forbidMiniGoals) return false;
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
        rotation: computeInwardGoalRotation(leftGoalX, centerY, centerX, centerY),
        scale: 0.85,
      },
      {
        id: `eq-var-goal-r-${existingGoalCount + 2}`,
        tipo: 'arco',
        x: rightGoalX,
        y: centerY,
        color: '#ffffff',
        rotation: computeInwardGoalRotation(rightGoalX, centerY, centerX, centerY),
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
    return true;
  };

  // Helper: Inject 2 exterior support Jokers on opposite flanks/channels with cone/goal clearance
  // and realistic parallel lateral sliding along their polygon cone edges
  const applyExteriorJokersProgression = (): boolean => {
    if (constraints.forbidJokers) return false;
    if (existingBaseJokers.length > 0 && !explicitlyAddsExtraJoker && !wantsExteriorJokers) {
      return false;
    }
    const freeNums = getNextFreeJokerNumbers(firstFrame.jugadores, 2);
    if (freeNums.length < 2) return false;
    const jokerColor = resolveHighContrastJokerColor(firstFrame.jugadores);
    const [jNum1, jNum2] = freeNums;
    const refPoly = extractReferencePolygon(cloned.equipment, firstFrame.zonas);
    const varSurface = { minX: 6, maxX: 94, minY: 7, maxY: 93 };
    const baseSlots =
      refPoly.length >= 3
        ? computeCleanExteriorAmplitudeSlots(
            refPoly,
            2,
            firstFrame.jugadores.map((p) => ({ x: p.x, y: p.y, equipo: p.equipo })),
            varSurface,
            { amplitudeMode: true, equipment: cloned.equipment }
          )
        : computeLinearDuelExteriorJokerSlots(
            firstFrame.jugadores.map((p) => ({ x: p.x, y: p.y, equipo: p.equipo })),
            cloned.equipment,
            varSurface
          );
    let prevJ1 = baseSlots[0] ?? { x: centerX, y: 14 };
    let prevJ2 = baseSlots[1] ?? { x: centerX, y: 86 };

    cloned.frames = cloned.frames.map((frame, fi) => {
      const passer = frame.jugadores.find((p) => p.equipo === 'A') ?? frame.jugadores[0];
      const originX = frame.pelotas[0]?.x ?? passer?.x ?? centerX;
      const originY = frame.pelotas[0]?.y ?? passer?.y ?? centerY;
      const defenders = frame.jugadores
        .filter((p) => p.equipo === 'B')
        .map((p) => ({ x: p.x, y: p.y }));
      const otherPts = frame.jugadores.map((p) => ({ x: p.x, y: p.y }));

      const pos1 =
        fi > 0 && refPoly.length >= 3
          ? computeParallelExteriorSlide(
              prevJ1,
              { x: originX, y: originY },
              defenders,
              refPoly,
              varSurface,
              {
                equipment: cloned.equipment,
                otherPlayers: [...otherPts, prevJ2],
                minOutwardMargin: 3.8,
                encourageActiveSupport: true,
                preferSign: fi % 2 === 0 ? 1 : -1,
              }
            ).pt
          : fi > 0
            ? {
                x: clampVariantCoord(prevJ1.x + (fi % 2 === 0 ? 3.2 : -3.2), 10, 90),
                y: prevJ1.y,
              }
            : prevJ1;
      const pos2 =
        fi > 0 && refPoly.length >= 3
          ? computeParallelExteriorSlide(
              prevJ2,
              { x: originX, y: originY },
              defenders,
              refPoly,
              varSurface,
              {
                equipment: cloned.equipment,
                otherPlayers: [...otherPts, pos1],
                minOutwardMargin: 3.8,
                encourageActiveSupport: true,
                preferSign: fi % 2 === 0 ? -1 : 1,
              }
            ).pt
          : fi > 0
            ? {
                x: clampVariantCoord(prevJ2.x + (fi % 2 === 0 ? -3.2 : 3.2), 10, 90),
                y: prevJ2.y,
              }
            : prevJ2;
      prevJ1 = pos1;
      prevJ2 = pos2;

      const joker1: PitchPlayer = {
        id: `joker-C${jNum1}`,
        dorsal: jNum1,
        nombre: `Comodín ${jNum1}`,
        sigla: `C${jNum1}`,
        equipo: 'neutral',
        customColor: jokerColor,
        customTextColor: '#0f172a',
        x: clampVariantCoord(pos1.x, 5, 95),
        y: clampVariantCoord(pos1.y, 6, 94),
      };
      const joker2: PitchPlayer = {
        id: `joker-C${jNum2}`,
        dorsal: jNum2,
        nombre: `Comodín ${jNum2}`,
        sigla: `C${jNum2}`,
        equipo: 'neutral',
        customColor: jokerColor,
        customTextColor: '#0f172a',
        x: clampVariantCoord(pos2.x, 5, 95),
        y: clampVariantCoord(pos2.y, 6, 94),
      };

      const targetJoker = fi % 2 === 0 ? joker1 : joker2;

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
    return true;
  };

  // Helper: Tactical Systems progression (line heights, pressing, fullback overlap + winger inside)
  const applySystemTacticalProgression = (): boolean => {
    const wantsLowBlock = /\b(bloque\s+bajo|repliegue|compactar|proteger|defensiv)\b/i.test(cue) || cycle % 3 === 2;
    const wantsOverlap = /\b(desdoblamiento|interioriz|amplitud|banda|carril|extremo)\b/i.test(cue) || cycle % 3 === 1;

    cloned.frames = cloned.frames.map((frame, fi) => {
      const stepFactor = cloned.frames.length > 1 ? (fi + 1) / cloned.frames.length : 1;
      const addedArrows: PitchArrow[] = [];

      const nextPlayers = frame.jugadores.map((p) => {
        if (p.dorsal === 1) return p; // Keep goalkeepers anchored
        if (wantsOverlap && p.equipo === 'A') {
          const isWideBand = p.y < 24 || p.y > 76;
          if (isWideBand && p.x < 55) {
            // Fullback overlaps wide and forward
            const nx = clampVariantCoord(p.x + 9 * stepFactor, 12, 86);
            const ny = clampVariantCoord(p.y < 50 ? Math.max(8, p.y - 4) : Math.min(92, p.y + 4), 8, 92);
            if (fi === 0) {
              addedArrows.push({
                id: `arr-var-overlap-${p.id}`,
                tipo: 'curva_flecha',
                x1: p.x,
                y1: p.y,
                x2: clampVariantCoord(p.x + 11, 12, 88),
                y2: ny,
                cx: clampVariantCoord(p.x + 6, 10, 90),
                cy: clampVariantCoord(p.y < 50 ? 6 : 94, 5, 95),
                color: '#38bdf8',
              });
            }
            return { ...p, x: nx, y: ny };
          }
          if (isWideBand && p.x >= 55) {
            // Winger cuts inside into half-space
            const ny = clampVariantCoord(p.y < 50 ? p.y + 11 * stepFactor : p.y - 11 * stepFactor, 22, 78);
            return { ...p, y: ny };
          }
        }

        const shiftX = wantsLowBlock
          ? p.equipo === 'A'
            ? -6.5 * stepFactor
            : 4.5 * stepFactor
          : p.equipo === 'A'
            ? 7.5 * stepFactor
            : -4.5 * stepFactor;
        return {
          ...p,
          x: clampVariantCoord(p.x + shiftX, 10, 90),
        };
      });

      const ball = frame.pelotas[0];
      const leadA = nextPlayers.find((p) => p.equipo === 'A' && p.dorsal !== 1);
      if (leadA) {
        addedArrows.push({
          id: `arr-var-sys-${fi + 1}`,
          tipo: wantsLowBlock ? 'movimiento' : 'pase',
          x1: ball?.x ?? leadA.x,
          y1: ball?.y ?? leadA.y,
          x2: clampVariantCoord((ball?.x ?? leadA.x) + (wantsLowBlock ? -10 : 12), 12, 88),
          y2: clampVariantCoord((ball?.y ?? leadA.y) + (fi % 2 === 0 ? -7 : 7), 14, 86),
          color: wantsLowBlock ? '#f97316' : '#facc15',
          trajectory: 'raso',
        });
      }

      return {
        ...frame,
        jugadores: nextPlayers,
        flechas: [...frame.flechas, ...addedArrows],
      };
    });
    return true;
  };

  // Helper: Duels progression (1v1/2v1/2v2 -> add support/recovery player or orientation switch)
  const applyDuelProgression = (): boolean => {
    const cap = resolveModalityPlayerCap(methodologyContext?.modalidad);
    const wantsDefensiveSupport = /\b(defens|recuper|cobertura|repliegue)\b/i.test(cue) || cycle % 2 === 1;
    const supportTeam: 'A' | 'B' =
      wantsDefensiveSupport && !constraints.forbidExtraRivals ? 'B' : 'A';
    const nextDorsal = getNextFreeTeamDorsal(firstFrame.jugadores, supportTeam, cap);

    if (nextDorsal !== null) {
      const goals = cloned.equipment.filter((e) => e.tipo === 'arco');
      const rightGoal = goals.find((g) => g.x >= centerX);
      const leftGoal = goals.find((g) => g.x < centerX);
      let startX = clampVariantCoord(supportTeam === 'A' ? minX - 6 : maxX + 6, 12, 88);
      if (rightGoal && startX >= rightGoal.x - 4) {
        startX = clampVariantCoord(rightGoal.x - 10, 12, 84);
      }
      if (leftGoal && startX <= leftGoal.x + 4) {
        startX = clampVariantCoord(leftGoal.x + 10, 16, 88);
      }
      const startY = clampVariantCoord(centerY + (cycle % 2 === 0 ? -16 : 16), 14, 86);
      cloned.frames = cloned.frames.map((frame, fi) => {
        const progress = cloned.frames.length > 1 ? fi / (cloned.frames.length - 1) : 1;
        const px = clampVariantCoord(startX + (centerX - startX) * 0.55 * progress, 10, 90);
        const py = clampVariantCoord(startY + (centerY - startY) * 0.45 * progress, 12, 88);
        const supportPlayer: PitchPlayer = {
          id: `var-duel-${supportTeam}-${nextDorsal}`,
          dorsal: nextDorsal,
          nombre: supportTeam === 'A' ? `Apoyo ${nextDorsal}` : `Cobertura ${nextDorsal}`,
          equipo: supportTeam,
          x: px,
          y: py,
        };
        const runArrow: PitchArrow = {
          id: `arr-var-duel-${fi + 1}`,
          tipo: 'movimiento',
          x1: px,
          y1: py,
          x2: clampVariantCoord(centerX, 16, 84),
          y2: clampVariantCoord(centerY, 16, 84),
          color: supportTeam === 'A' ? '#38bdf8' : '#f97316',
        };
        return {
          ...frame,
          jugadores: [...frame.jugadores, supportPlayer],
          flechas: [...frame.flechas, runArrow],
        };
      });
      return true;
    }
    return false;
  };

  // Helper: Drills / Analytical / Circuits progression (only using enabled materials!)
  const applyDrillStationProgression = (): boolean => {
    const preferredOrder: Array<PitchEquipment['tipo']> = [
      'cono',
      'plato',
      'estaca',
      'valla',
      'escalera',
      'arco',
    ];
    const chosenEqType = preferredOrder.find((t) => constraints.allowedEquipment.has(t));

    const stationX = clampVariantCoord(centerX + (cycle % 2 === 0 ? 12 : -12), 18, 82);
    const stationY = clampVariantCoord(centerY + (cycle % 2 === 0 ? -14 : 14), 16, 84);

    if (chosenEqType) {
      const stationColor =
        chosenEqType === 'arco'
          ? '#ffffff'
          : chosenEqType === 'valla'
            ? '#38bdf8'
            : chosenEqType === 'plato' || chosenEqType === 'escalera'
              ? '#facc15'
              : '#f97316';
      const newEq: PitchEquipment[] =
        chosenEqType === 'cono' || chosenEqType === 'plato'
          ? [
              {
                id: `eq-var-station-1-${Date.now()}`,
                tipo: chosenEqType,
                x: clampVariantCoord(stationX, 12, 88),
                y: clampVariantCoord(stationY - 4, 10, 90),
                color: stationColor,
              },
              {
                id: `eq-var-station-2-${Date.now()}`,
                tipo: chosenEqType,
                x: clampVariantCoord(stationX, 12, 88),
                y: clampVariantCoord(stationY + 4, 10, 90),
                color: stationColor,
              },
            ]
          : [
              {
                id: `eq-var-station-1-${Date.now()}`,
                tipo: chosenEqType,
                x: stationX,
                y: stationY,
                color: stationColor,
                ...(chosenEqType === 'arco'
                  ? { rotation: computeInwardGoalRotation(stationX, stationY, centerX, centerY), scale: 0.85 }
                  : {}),
              },
            ];
      cloned.equipment = [...cloned.equipment, ...newEq];
    }

    cloned.frames = cloned.frames.map((frame, fi) => {
      const runner = frame.jugadores.find((p) => p.equipo === 'A' && p.dorsal !== 1) ?? frame.jugadores[0];
      const nextPlayers = frame.jugadores.map((p) =>
        runner && p.id === runner.id && fi >= 1
          ? {
              ...p,
              x: clampVariantCoord((p.x + stationX) / 2, 10, 90),
              y: clampVariantCoord((p.y + stationY) / 2, 12, 88),
            }
          : p
      );
      const drillArrow: PitchArrow = {
        id: `arr-var-drill-${fi + 1}`,
        tipo: fi % 2 === 0 ? 'zigzag' : 'pase',
        x1: runner?.x ?? centerX,
        y1: runner?.y ?? centerY,
        x2: stationX,
        y2: stationY,
        color: fi % 2 === 0 ? '#38bdf8' : '#facc15',
        trajectory: 'raso',
      };
      return {
        ...frame,
        jugadores: nextPlayers,
        flechas: [...frame.flechas, drillArrow],
      };
    });
    return true;
  };

  // Helper: Shaded scoring/support zone progression (zero disallowed materials or jokers)
  const applyTacticalZoneProgression = (): void => {
    const zoneW = clampVariantCoord(Math.max(14, (maxX - minX) * 0.35), 14, 30);
    const zoneH = clampVariantCoord(Math.max(18, (maxY - minY) * 0.45), 18, 36);
    const zoneX = clampVariantCoord(centerX - zoneW / 2, 10, 90 - zoneW);
    const zoneY = clampVariantCoord(centerY - zoneH / 2, 10, 90 - zoneH);
    const progressionZone: PitchZone = {
      id: `zone-var-prog-${cycle + 1}`,
      forma: 'rect',
      x: zoneX,
      y: zoneY,
      width: zoneW,
      height: zoneH,
      color: '#38bdf8',
      fillColor: '#38bdf8',
      strokeColor: '#38bdf8',
      fillOpacity: 0.18,
      strokeStyle: 'dashed',
    };

    cloned.frames = cloned.frames.map((frame, fi) => {
      const ball = frame.pelotas[0] ?? { x: centerX, y: centerY };
      let nextPlayers = frame.jugadores.map((p) => {
        if (p.equipo !== 'B' || p.dorsal === 1) return p;
        const dx = ball.x - p.x;
        const dy = ball.y - p.y;
        const dist = Math.hypot(dx, dy) || 1;
        const pull = Math.min(4.2, dist * 0.22);
        return {
          ...p,
          x: clampVariantCoord(p.x + (dx / dist) * pull, 8, 92),
          y: clampVariantCoord(p.y + (dy / dist) * pull, 10, 90),
        };
      });
      if (refPolyForVariant.length >= 3) {
        const interiorGroup = nextPlayers.filter((p) => isPointInPolygon(p, refPolyForVariant));
        if (interiorGroup.length >= 2) {
          const posMap = new Map(interiorGroup.map((p) => [p.id, { x: p.x, y: p.y }]));
          const extObs = nextPlayers
            .filter((p) => !posMap.has(p.id))
            .map((p) => ({ x: p.x, y: p.y }));
          resolveInteriorPolygonPositions(
            interiorGroup.map((p) => p.id),
            posMap,
            refPolyForVariant,
            extObs,
            MIN_PLAYER_SEPARATION,
            2.4
          );
          nextPlayers = nextPlayers.map((p) => {
            const resolved = posMap.get(p.id);
            return resolved ? { ...p, x: resolved.x, y: resolved.y } : p;
          });
        }
      }
      const switchArrow: PitchArrow = {
        id: `arr-var-zone-${fi + 1}`,
        tipo: 'pase',
        x1: ball.x,
        y1: ball.y,
        x2: clampVariantCoord(centerX + (fi % 2 === 0 ? 14 : -14), 14, 86),
        y2: clampVariantCoord(centerY + (fi % 2 === 0 ? -10 : 10), 14, 86),
        color: '#38bdf8',
        trajectory: 'raso',
      };
      return {
        ...frame,
        jugadores: nextPlayers,
        zonas: [...frame.zonas, progressionZone],
        flechas: [...frame.flechas, switchArrow],
      };
    });
  };

  // Universal domain-driven dispatcher (honors explicit variant intent first, then cycles via "Otra Variante")
  let applied = false;
  if (wantsExteriorJokers && !wantsInteriorJoker) {
    applied = applyExteriorJokersProgression();
  } else if (wantsInteriorJoker && !wantsExteriorJokers) {
    applied = applyInteriorJokerProgression();
  } else if (wantsMiniGoals && !wantsExteriorJokers && !wantsInteriorJoker) {
    applied = applyMiniGoalsProgression();
  }

  if (!applied) {
    if (domain === 'rondo') {
      const rondoSteps =
        existingBaseJokers.length > 0 && !explicitlyAddsExtraJoker
          ? [applyMiniGoalsProgression]
          : [
              applyInteriorJokerProgression,
              applyExteriorJokersProgression,
              applyMiniGoalsProgression,
            ];
      for (let attempt = 0; attempt < rondoSteps.length && !applied; attempt++) {
        applied = rondoSteps[(cycle + attempt) % rondoSteps.length]();
      }
    } else if (domain === 'ssg') {
      const ssgSteps = wantsMiniGoals
        ? [applyMiniGoalsProgression, applyExteriorJokersProgression, applyInteriorJokerProgression]
        : wantsInteriorJoker
          ? [applyInteriorJokerProgression, applyMiniGoalsProgression, applyExteriorJokersProgression]
          : [applyExteriorJokersProgression, applyMiniGoalsProgression, applyInteriorJokerProgression];
      for (let attempt = 0; attempt < ssgSteps.length && !applied; attempt++) {
        applied = ssgSteps[(cycle + attempt) % ssgSteps.length]();
      }
    } else if (domain === 'system') {
      applied = applySystemTacticalProgression();
    } else if (domain === 'duel') {
      const duelSteps = wantsMiniGoals
        ? [applyMiniGoalsProgression, applyDuelProgression, applyExteriorJokersProgression]
        : wantsExteriorJokers
          ? [applyExteriorJokersProgression, applyDuelProgression, applyMiniGoalsProgression]
          : [applyDuelProgression, applyMiniGoalsProgression, applyInteriorJokerProgression];
      for (let attempt = 0; attempt < duelSteps.length && !applied; attempt++) {
        applied = duelSteps[(cycle + attempt) % duelSteps.length]();
      }
    } else {
      const drillSteps = wantsMiniGoals
        ? [applyMiniGoalsProgression, applyDrillStationProgression, applyInteriorJokerProgression]
        : wantsExteriorJokers
          ? [applyExteriorJokersProgression, applyDrillStationProgression, applyInteriorJokerProgression]
          : [applyDrillStationProgression, applyInteriorJokerProgression, applyMiniGoalsProgression];
      for (let attempt = 0; attempt < drillSteps.length && !applied; attempt++) {
        applied = drillSteps[(cycle + attempt) % drillSteps.length]();
      }
    }
  }

  if (!applied || areCompiledBoardsEquivalent(baseBoard, cloned)) {
    applyTacticalZoneProgression();
  }

  cloned.frames = enforceExteriorClearanceFromConesAndGoals(cloned.frames, cloned.equipment, {
    minX: 5,
    maxX: 95,
    minY: 6,
    maxY: 94,
  });
  cloned.frames = sanitizeLinearDuelDefenders(
    cloned.frames,
    cloned.equipment,
    undefined,
    fullCorpus
  );

  return cloned;
}

const VARIANT_CYCLE_PRESETS: ReadonlyArray<{
  domain?: ExerciseVariantDomain;
  nombre: string;
  descripcion: string;
}> = [
  {
    nombre: 'Variante: Comodín Interior (+1 Tercer Hombre)',
    descripcion:
      'Incorpora 1 comodín interior (apoyo interno / tercer hombre) para activar juego por dentro y líneas de pase hacia el lado opuesto.',
  },
  {
    nombre: 'Variante: Comodines Exteriores en Amplitud',
    descripcion:
      'Suma 2 comodines exteriores en bandas opuestas para generar superioridad numérica, apoyos laterales y cambios de orientación.',
  },
  {
    nombre: 'Variante: Transición con Mini-Porterías de Finalización',
    descripcion:
      'Añade transición rápida y finalización en mini-porterías tras completar la secuencia de pases (si Arcos móviles está habilitado).',
  },
  {
    nombre: 'Variante: Presión Coordinada y Zona de Progresión',
    descripcion:
      'Eleva la intensidad de presión y delimita una zona táctica de progresión con líneas de pase verticales y diagonales.',
  },
];

/**
 * Ensures `scenarios[1]` generated without an anchored lock (`isBaseAnchored === false`)
 * delivers a genuine, domain-appropriate tactical progression over `scenarios[0]` respecting
 * DT Rules and enabled materials, and locks its compiled snapshot so loading it onto the
 * board never re-compiles the Base prompt into a clone.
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
    methodologyContext?: VariantMethodologyContext;
  }
): GeminiScenario {
  const variantOwnPrompt = `${candidateScenario.nombre || ''} ${candidateScenario.descripcion || ''}`.trim();
  const isolatedCandidate = JSON.parse(JSON.stringify(candidateScenario)) as GeminiScenario;
  const candidateCompiled = compileAiScenarioToBoardState(
    {
      ...isolatedCandidate,
      basePrompt:
        isolatedCandidate.basePrompt ||
        baseScenario.tacticalPrompt ||
        compileOptions.methodologyContext?.basePrompt ||
        undefined,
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

  const cue = variantOwnPrompt.toLowerCase();
  const baseJokerCount = (baseCompiled.frames[0]?.jugadores ?? []).filter(
    (p) => p.equipo === 'neutral'
  ).length;
  const candNeutrals = (candidateCompiled.frames[0]?.jugadores ?? []).filter(
    (p) => p.equipo === 'neutral'
  );
  const candJokerCount = candNeutrals.length;
  const candPoly = extractReferencePolygon(
    candidateCompiled.equipment,
    candidateCompiled.frames[0]?.zonas
  );
  const candOutJokerCount =
    candPoly.length >= 3
      ? candNeutrals.filter((p) => !isPointInPolygon(p, candPoly)).length
      : 0;
  const explicitlyAddsJoker = promptExplicitlyAddsExtraJokers(variantOwnPrompt);
  const interiorOnlyJokers = promptSpecifiesInteriorOnlyJokers(variantOwnPrompt);
  const promisesPluralExteriorJokers =
    !interiorOnlyJokers &&
    /\b(comodines\s+exteriores|comodines\s+por\s+fuera|comodines\b.*\b(?:amplitud|bandas?\s+opuestas|exterior(?:es)?))\b/i.test(
      cue
    );
  const explicitTargetJokerMatch = cue.match(
    /\b(dos|tres|cuatro|segundo|segunda|[2-4])\s+(?:comod[ií]n(?:es)?|apoyos?\s+neutral(?:es)?)\b/i
  );
  const explicitTargetJokerCount = explicitTargetJokerMatch
    ? /^dos|segundo|segunda|2$/i.test(explicitTargetJokerMatch[1])
      ? 2
      : /^tres|3$/i.test(explicitTargetJokerMatch[1])
        ? 3
        : /^cuatro|4$/i.test(explicitTargetJokerMatch[1])
          ? 4
          : 2
    : null;
  const promisesJoker =
    (explicitlyAddsJoker || baseJokerCount === 0) &&
    /\b(\+\s*1|comod[ií]n|comodines|apoyo\s+interno|tercer\s+hombre)\b/i.test(cue);
  const constraints = extractVariantConstraints(compileOptions.methodologyContext);
  const requiredJokerCount = interiorOnlyJokers
    ? explicitTargetJokerCount ?? Math.max(1, baseJokerCount)
    : promisesPluralExteriorJokers
      ? Math.max(2, baseJokerCount + 2)
      : promisesJoker
        ? Math.max(explicitTargetJokerCount ?? 0, baseJokerCount + 1)
        : baseJokerCount;
  const missedPromisedJoker =
    !constraints.forbidJokers &&
    ((interiorOnlyJokers && (candJokerCount < requiredJokerCount || candOutJokerCount > 0)) ||
      ((promisesJoker || promisesPluralExteriorJokers) && candJokerCount < requiredJokerCount));

  const isEquivalent = areCompiledBoardsEquivalent(baseCompiled, candidateCompiled);

  if (!isEquivalent && !missedPromisedJoker) {
    // Lock the genuinely distinct compiled variant so "Cargar en Pizarra" loads it 1:1
    return boardStateToLockedGeminiScenario(candidateCompiled, {
      nombre: isolatedCandidate.nombre || 'Variante Táctica',
      descripcion: isolatedCandidate.descripcion || variantOwnPrompt || 'Progresión táctica',
      tacticalPrompt: variantOwnPrompt || isolatedCandidate.tacticalPrompt,
    });
  }

  const rawTitle = (isolatedCandidate.nombre || '').trim();
  const baseTitle = (baseScenario.nombre || '').trim();
  const resolvedTitle =
    rawTitle && rawTitle.toLowerCase() !== baseTitle.toLowerCase()
      ? rawTitle
      : `Variante: ${baseTitle || 'Progresión táctica con apoyos'}`;
  const resolvedDescription =
    (isolatedCandidate.descripcion || '').trim() ||
    'Progresión táctica con comodines de apoyo y nuevas líneas de pase.';

  const progressedBoard = buildProgressedUnlockedVariantBoard(
    baseCompiled,
    resolvedTitle,
    resolvedDescription,
    compileOptions.methodologyContext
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

export const MAX_ACCUMULATED_VARIANTS = 5;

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

export interface AiPanelSessionSummary {
  hasSession: boolean;
  scenarioCount: number;
  activeScenarioName: string | null;
  editingVariantName: string | null;
  isLoading: boolean;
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
  onLoadBoardSnapshot?: (snapshot: BoardState, label?: string, customToast?: string) => void;
  onApplyVoiceTactics?: (parsed: ParsedVoiceTactics) => void;
  onSaveToLibrary: (
    response: GeminiExerciseResponse,
    scenario: GeminiScenario
  ) => Promise<boolean> | boolean | void;
  onResultGenerated?: (response: GeminiExerciseResponse) => void;
  onAnchoredScenarioChange?: (anchored: AnchoredScenario | null) => void;
  onModalityChange?: (modality: CoachModalityOption) => void;
  onEnterVariantEditMode?: () => void;
  onSessionSummaryChange?: (summary: AiPanelSessionSummary) => void;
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
  onEnterVariantEditMode,
  onSessionSummaryChange,
  projectResetKey = 0,
  externalProgression,
  externalPromptDraft,
}) => {
  const { account, getIdToken, canUseFeature, consumeFeature, openUpgradeModal } = useAuth();
  const [prompt, setPrompt] = useState('');
  const [includeVariantInPrompt, setIncludeVariantInPrompt] = useState(false);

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
  const variantCycleRef = useRef(0);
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
  const [editingVariantIndex, setEditingVariantIndex] = useState<number | null>(null);
  const variantSyncSkipRef = useRef<boolean>(false);
  const lastSyncedVariantKeyRef = useRef<string>('');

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
    setIncludeVariantInPrompt(false);
    setEditingVariantIndex(null);
    onModalityChange?.(syncedModality);
  }, [projectResetKey, pitchMode, onModalityChange]);

  useEffect(() => {
    if (!externalProgression) return;
    setEditingVariantIndex(null);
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

  // Persist manual board edits directly onto the active variant while keeping Base (scenarios[0]) untouched
  useEffect(() => {
    if (editingVariantIndex === null || editingVariantIndex < 1) return;
    if (!currentBoardState || !result || !result.escenarios[editingVariantIndex]) return;
    if (variantSyncSkipRef.current) {
      variantSyncSkipRef.current = false;
      lastSyncedVariantKeyRef.current = JSON.stringify({
        p: currentBoardState.pitchMode,
        e: currentBoardState.equipment,
        f: currentBoardState.frames,
      });
      return;
    }
    const boardKey = JSON.stringify({
      p: currentBoardState.pitchMode,
      e: currentBoardState.equipment,
      f: currentBoardState.frames,
    });
    if (boardKey === lastSyncedVariantKeyRef.current) return;
    lastSyncedVariantKeyRef.current = boardKey;

    const targetVar = result.escenarios[editingVariantIndex];
    const updatedVariant = boardStateToLockedGeminiScenario(currentBoardState, {
      nombre: targetVar.nombre,
      descripcion: targetVar.descripcion,
      tacticalPrompt: targetVar.tacticalPrompt,
    });
    const nextScenarios = result.escenarios.map((sc, idx) =>
      idx === editingVariantIndex ? updatedVariant : sc
    );
    const nextResult: GeminiExerciseResponse = {
      ...result,
      escenarios: nextScenarios,
    };
    setResult(nextResult);
    onResultGenerated?.(nextResult);
  }, [currentBoardState, editingVariantIndex]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const promptTextareaRef = useRef<HTMLTextAreaElement>(null);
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

    const existingVariants = Math.max(0, (result?.escenarios?.length ?? 1) - 1);
    setAnchoredScenario(captured);
    saveAnchoredScenarioToStorage(captured);
    onAnchoredScenarioChange?.(captured);
    setIsVariantMode(true);
    setEditingVariantIndex(null);
    setVariantCount(existingVariants);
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
    const currentTotal = result?.escenarios?.length ?? 0;
    const nextVariantNum = Math.max(1, currentTotal || variantCount + 1);
    if (currentTotal >= 1 + MAX_ACCUMULATED_VARIANTS) {
      showTimedToast(`Máximo de ${MAX_ACCUMULATED_VARIANTS} variantes alcanzado para esta base`);
      return;
    }

    // Ensure Base (scenarios[0]) is anchored cleanly without mutating or dropping existing scenarios[0..N]
    let anchorToUse = anchoredScenario;
    if (!anchorToUse && result && result.escenarios[0]) {
      const baseEsc = JSON.parse(JSON.stringify(result.escenarios[0])) as GeminiScenario;
      const compiledBase = compileAiScenarioToBoardState(baseEsc, {
        activePitchMode: baseEsc.tipoCancha || pitchMode,
        isPitchFlipped: Boolean(isPitchFlipped),
        tacticalPrompt: baseEsc.tacticalPrompt || undefined,
        teamAppearance,
        coachProfile,
      });
      anchorToUse = captureAnchoredScenarioFromBoard(compiledBase, {
        title: baseEsc.nombre || result.titulo,
        category: objetivoTactico,
        modality: modalidad,
      });
    } else if (!anchorToUse && currentBoardState) {
      anchorToUse = captureAnchoredScenarioFromBoard(currentBoardState, {
        title: result?.titulo,
        category: objetivoTactico,
        modality: modalidad,
      });
    }

    if (anchorToUse) {
      setAnchoredScenario(anchorToUse);
      saveAnchoredScenarioToStorage(anchorToUse);
      onAnchoredScenarioChange?.(anchorToUse);
    }

    setIsVariantMode(true);
    setEditingVariantIndex(null);
    setVariantCount(Math.max(0, currentTotal - 1));
    setActiveScenarioIndex(0);
    setPrompt('');
    window.setTimeout(() => {
      promptTextareaRef.current?.focus();
    }, 30);
    showTimedToast(`Listo para añadir Variante ${nextVariantNum} (Base y variantes previas intactas)`);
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
    if (idx === 0) {
      setEditingVariantIndex(null);
    } else if (editingVariantIndex !== null && editingVariantIndex !== idx) {
      setEditingVariantIndex(null);
    }
    variantSyncSkipRef.current = true;
    const isolatedEsc = JSON.parse(JSON.stringify(esc)) as GeminiScenario;

    // For Variants (idx >= 1) or locked scenarios, compile & load the EXACT isolated snapshot
    // without EVER re-compiling the Base prompt or dragging leftover frames/equipment.
    if (isolatedEsc.anchoredVariantLock || idx >= 1) {
      const compiledVariant = compileAiScenarioToBoardState(isolatedEsc, {
        activePitchMode: isolatedEsc.tipoCancha || pitchMode,
        isPitchFlipped: Boolean(isPitchFlipped),
        tacticalPrompt: isolatedEsc.tacticalPrompt,
        teamAppearance,
        coachProfile,
      });
      const deepSnapshot = JSON.parse(JSON.stringify(compiledVariant)) as BoardState;
      lastAiSnapshotRef.current = deepSnapshot;
      if (onLoadBoardSnapshot) {
        onLoadBoardSnapshot(
          deepSnapshot,
          isolatedEsc.nombre,
          `Escenario "${isolatedEsc.nombre}" cargado en la pizarra`
        );
      } else {
        onLoadScenario(isolatedEsc);
      }
      return;
    }

    const prepared: GeminiScenario = {
      ...applySpaceSelectionToScenario(isolatedEsc, espacio, modalidad, {
        currentPitchMode: pitchMode,
        promptText: prompt,
      }),
      tacticalPrompt: prompt.trim() || isolatedEsc.tacticalPrompt || undefined,
    };
    const compiledBase = compileAiScenarioToBoardState(prepared, {
      activePitchMode: pitchMode,
      isPitchFlipped: Boolean(isPitchFlipped),
      tacticalPrompt: prepared.tacticalPrompt,
      teamAppearance,
      coachProfile,
    });
    const deepBaseSnapshot = JSON.parse(JSON.stringify(compiledBase)) as BoardState;
    lastAiSnapshotRef.current = deepBaseSnapshot;

    if (onLoadBoardSnapshot) {
      onLoadBoardSnapshot(
        deepBaseSnapshot,
        prepared.nombre,
        `Escenario "${prepared.nombre}" cargado en la pizarra`
      );
    } else {
      onLoadScenario(prepared);
    }

    // Auto-capture the loaded Base exercise into anchoredScenario memory
    const captured = captureAnchoredScenarioFromBoard(deepBaseSnapshot, {
      title: isolatedEsc.nombre || result?.titulo,
      category: objetivoTactico,
      modality: modalidad,
    });
    if (captured) {
      setAnchoredScenario(captured);
      saveAnchoredScenarioToStorage(captured);
      onAnchoredScenarioChange?.(captured);
    }
  };

  const handleToggleEditVariant = (esc: GeminiScenario, idx: number) => {
    if (idx < 1) return;
    if (editingVariantIndex === idx) {
      setEditingVariantIndex(null);
      showTimedToast('Edición de variante finalizada');
      return;
    }
    if (activeScenarioIndex !== idx) {
      handleLoadScenarioCard(esc, idx);
    } else {
      variantSyncSkipRef.current = true;
    }
    setEditingVariantIndex(idx);
    onEnterVariantEditMode?.();
    showTimedToast(`Editando "${esc.nombre}" — cambios manuales e IA solo sobre esta variante`);
  };

  /**
   * Replaces ONLY `scenarios[1]` (keeping `scenarios[0]` 100% untouched) with a new
   * domain-appropriate tactical progression respecting active DT Rules and enabled materials.
   */
  const handleRegenerateVariantOnly = () => {
    if (!result || result.escenarios.length === 0) return;
    setEditingVariantIndex(null);
    const baseScenario = JSON.parse(JSON.stringify(result.escenarios[0])) as GeminiScenario;
    const baseCompiled = compileAiScenarioToBoardState(baseScenario, {
      activePitchMode: baseScenario.tipoCancha || pitchMode,
      isPitchFlipped: Boolean(isPitchFlipped),
      tacticalPrompt: baseScenario.tacticalPrompt || prompt.trim() || undefined,
      teamAppearance,
      coachProfile,
    });

    variantCycleRef.current += 1;
    const nextCycle = variantCycleRef.current;
    const preset = VARIANT_CYCLE_PRESETS[nextCycle % VARIANT_CYCLE_PRESETS.length];
    const methodologyCtx: VariantMethodologyContext = {
      coachProfile,
      selectedMaterials,
      modalidad,
      espacio,
      objetivoTactico,
      dtRulesText: dtRules,
      basePrompt: baseScenario.tacticalPrompt || prompt.trim(),
      variantCycleIndex: nextCycle,
    };

    const progressedBoard = buildProgressedUnlockedVariantBoard(
      baseCompiled,
      preset.nombre,
      preset.descripcion,
      methodologyCtx
    );
    const nextVariantScenario = boardStateToLockedGeminiScenario(progressedBoard, {
      nombre: preset.nombre,
      descripcion: preset.descripcion,
      tacticalPrompt: preset.nombre,
    });

    const preservedTail = result.escenarios
      .slice(2)
      .map((sc) => JSON.parse(JSON.stringify(sc)) as GeminiScenario);
    const nextResult: GeminiExerciseResponse = {
      ...result,
      escenarios: [baseScenario, nextVariantScenario, ...preservedTail],
    };
    setResult(nextResult);
    onResultGenerated?.(nextResult);
    showTimedToast('Nueva variante generada (Base intacta)');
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
    if (!isOpen && isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    }
  }, [isOpen, isListening]);

  useEffect(() => {
    if (!onSessionSummaryChange) return;
    const scenarios = result?.escenarios ?? [];
    const activeScenario = scenarios[activeScenarioIndex] ?? null;
    const editingVariant =
      editingVariantIndex !== null && editingVariantIndex >= 1
        ? scenarios[editingVariantIndex] ?? null
        : null;
    const hasSession = Boolean(
      scenarios.length > 0 ||
        editingVariant !== null ||
        prompt.trim().length > 0 ||
        isVariantMode ||
        loading
    );
    onSessionSummaryChange({
      hasSession,
      scenarioCount: scenarios.length,
      activeScenarioName: activeScenario?.nombre ?? null,
      editingVariantName: editingVariant?.nombre ?? null,
      isLoading: loading,
    });
  }, [
    onSessionSummaryChange,
    result,
    activeScenarioIndex,
    editingVariantIndex,
    prompt,
    isVariantMode,
    loading,
  ]);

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
    const cleanPromptText = prompt.trim();
    if (!cleanPromptText) return;
    // In Variant Edit mode, "Aplicar" runs incremental AI editing over the active variant state
    if (
      editingVariantIndex !== null &&
      editingVariantIndex >= 1 &&
      result &&
      result.escenarios[editingVariantIndex]
    ) {
      await handleGenerate(false);
      return;
    }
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

      const isEditingActiveVariant =
        editingVariantIndex !== null &&
        editingVariantIndex >= 1 &&
        Boolean(result && result.escenarios[editingVariantIndex]) &&
        Boolean(currentBoardState);

      const activeVariantAnchor = !isEditingActiveVariant && isVariantMode ? anchoredScenario : null;
      const existingScenarioCount = result?.escenarios?.length ?? 0;
      const targetVariantNumber = Math.max(1, existingScenarioCount || variantCount + 1);
      const activeVariantAnchorBoard: BoardState | null = activeVariantAnchor
        ? {
            pitchMode: activeVariantAnchor.pitchType,
            isPitchFlipped: activeVariantAnchor.isPitchFlipped,
            showThirdsZones: activeVariantAnchor.showThirdsZones,
            showPlayerNames: false,
            boardMode: 'animation',
            equipment: activeVariantAnchor.equipment,
            frames: activeVariantAnchor.baseSteps,
            activeFrameIndex: 0,
            teamAppearance,
          }
        : null;

      const resolvedBoardSnapshot = resolveBaseBoardSnapshotForAiRequest({
        analyzeBoard,
        isEditingActiveVariant,
        currentBoardState,
        activeVariantAnchorBoard,
        cleanPrompt,
        fallbackPitchMode: pitchMode,
        fallbackIsPitchFlipped: Boolean(isPitchFlipped),
        fallbackTeamAppearance: teamAppearance,
      });

      const analyzeEquipFilter = analyzeBoard
        ? resolveAnalyzeBoardEquipmentFilter({
            snapshot: resolvedBoardSnapshot,
            allowedEquipmentTypes,
            materialesDisponibles: selectedMaterials.join(', '),
            userPrompt: cleanPrompt,
          })
        : {
            allowedEquipmentTypes,
            materialesDisponibles: selectedMaterials.join(', '),
            suppressedUnplacedMarkers: false,
          };

      const baseTextPrompt =
        cleanPrompt ||
        (cleanObjetivo
          ? `Diseña un ejercicio de ${cleanObjetivo} para ${promptOverrides.modalidad}.`
          : `Diseña un ejercicio táctico para ${promptOverrides.modalidad}.`);
      const variantRequestClause =
        includeVariantInPrompt && !/\bvariantes?\b/i.test(baseTextPrompt)
          ? '\nIncluye además una variante progresiva coherente como segundo escenario.'
          : '';

      const effectivePrompt = isEditingActiveVariant
        ? `[EDICIÓN INCREMENTAL DE VARIANTE — MANTENER LA BASE]: Aplica únicamente los cambios solicitados sobre el estado actual de esta variante (snapshot adjunto, incluyendo ajustes manuales previos), conservando intactos todos los pasos, jugadores, comodines y materiales no mencionados.\nInstrucción del entrenador: ${cleanPrompt || 'Optimiza los detalles tácticos de esta variante manteniendo la base actual.'}`
        : activeVariantAnchor
          ? buildAnchoredVariantPrompt(activeVariantAnchor, targetVariantNumber, cleanPrompt)
          : contextPrefix +
            (analyzeBoard
              ? buildAnalyzeBoardDefaultPrompt(resolvedBoardSnapshot, cleanPrompt)
              : `${baseTextPrompt}${variantRequestClause}`);

      const effectivePitchModeActual = analyzeBoard
        ? currentBoardState?.pitchMode ?? pitchMode
        : activeVariantAnchor
          ? activeVariantAnchor.pitchType
          : pitchMode;
      const effectiveIsPitchFlipped = analyzeBoard
        ? currentBoardState
          ? Boolean(currentBoardState.isPitchFlipped)
          : Boolean(isPitchFlipped)
        : activeVariantAnchor
          ? activeVariantAnchor.isPitchFlipped
          : Boolean(isPitchFlipped);

      const data = await generateTacticalExercise(
        idToken,
        {
          prompt: effectivePrompt,
          modalidad: promptOverrides.modalidad,
          cantidadJugadores: promptOverrides.cantidadJugadores,
          espacio: promptOverrides.espacio,
          objetivoTactico: cleanObjetivo,
          lineasTrabajo,
          materialesDisponibles: analyzeEquipFilter.materialesDisponibles,
          coachMethodologyRules: serializeCoachProfileForPrompt(coachProfile, cleanDtRules, {
            promptText: cleanPrompt,
            activePitchMode: effectivePitchModeActual,
            isPitchFlipped: effectiveIsPitchFlipped,
          }),
          allowedEquipmentTypes: analyzeEquipFilter.allowedEquipmentTypes,
          pitchModeActual: effectivePitchModeActual,
          isPitchFlipped: effectiveIsPitchFlipped,
          ...(resolvedBoardSnapshot ? { baseBoardSnapshot: resolvedBoardSnapshot } : {}),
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
      if (isEditingActiveVariant && result && editingVariantIndex !== null && currentBoardState) {
        const prevVariant = result.escenarios[editingVariantIndex];
        const rawUpdated = data.escenarios[0];
        if (prevVariant && rawUpdated) {
          const compiledUpdated = compileAiScenarioToBoardState(
            {
              ...rawUpdated,
              tipoCancha: currentBoardState.pitchMode,
              tacticalPrompt: cleanPrompt || prevVariant.tacticalPrompt || undefined,
              anchoredVariantLock: false,
            },
            {
              activePitchMode: currentBoardState.pitchMode,
              isPitchFlipped: Boolean(isPitchFlipped),
              tacticalPrompt: cleanPrompt || prevVariant.tacticalPrompt || undefined,
              teamAppearance,
              coachProfile,
            }
          );
          const lockedUpdatedVariant = boardStateToLockedGeminiScenario(compiledUpdated, {
            nombre: prevVariant.nombre,
            descripcion:
              rawUpdated.descripcion?.trim() || prevVariant.descripcion || cleanPrompt,
            tacticalPrompt: cleanPrompt || prevVariant.tacticalPrompt,
          });
          const nextScenarios = result.escenarios.map((sc, idx) =>
            idx === editingVariantIndex ? lockedUpdatedVariant : sc
          );
          const nextResult: GeminiExerciseResponse = {
            ...result,
            escenarios: nextScenarios,
          };
          const deepCompiled = JSON.parse(JSON.stringify(compiledUpdated)) as BoardState;
          variantSyncSkipRef.current = true;
          lastSyncedVariantKeyRef.current = JSON.stringify({
            p: deepCompiled.pitchMode,
            e: deepCompiled.equipment,
            f: deepCompiled.frames,
          });
          lastAiSnapshotRef.current = deepCompiled;
          setResult(nextResult);
          onResultGenerated?.(nextResult);
          if (onLoadBoardSnapshot) {
            onLoadBoardSnapshot(
              deepCompiled,
              lockedUpdatedVariant.nombre,
              `Variante "${lockedUpdatedVariant.nombre}" actualizada (Base original intacta)`
            );
          } else {
            onLoadScenario(lockedUpdatedVariant);
          }
          showTimedToast('Variante actualizada con IA (Base original intacta)');
        }
      } else if (activeVariantAnchor) {
        // If the variant prompt (or inherited Base prompt) is a deterministic rondo/multizone
        // exercise, compile it directly via compileAiScenarioToBoardState so interior/exterior
        // neutral parity and exact polygon geometry are strictly preserved on the appended variant.
        let precomputedVariant: GeminiScenario | undefined;
        const baseScenarioPrompt =
          result?.escenarios?.[0]?.tacticalPrompt ||
          activeVariantAnchor.title ||
          '';
        const directVariantRondo = parseRondoRequest(cleanPrompt);
        const baseIsRondo = Boolean(parseRondoRequest(baseScenarioPrompt));
        const rawCandidate = data.escenarios[0] ?? {
          nombre: `Variante ${targetVariantNumber}: ${cleanPrompt || activeVariantAnchor.title}`,
          descripcion: cleanPrompt || `Variante ${targetVariantNumber} sobre ${activeVariantAnchor.title}`,
          tipoCancha: activeVariantAnchor.pitchType,
          materialesEnCancha: [],
          fotogramas: [],
        };
        const variantDirectiveText =
          cleanPrompt ||
          `${rawCandidate.nombre || ''} ${rawCandidate.descripcion || ''}`.trim();

        if (directVariantRondo || baseIsRondo) {
          const compiledRondoBoard = compileAiScenarioToBoardState(
            {
              ...rawCandidate,
              tipoCancha: activeVariantAnchor.pitchType,
              basePrompt: baseScenarioPrompt || undefined,
              tacticalPrompt: variantDirectiveText || undefined,
              anchoredVariantLock: false,
            },
            {
              activePitchMode: activeVariantAnchor.pitchType,
              isPitchFlipped: activeVariantAnchor.isPitchFlipped,
              tacticalPrompt: variantDirectiveText || undefined,
              teamAppearance,
              coachProfile,
            }
          );
          const rawName = (rawCandidate.nombre || cleanPrompt || activeVariantAnchor.title).trim();
          const variantTitle = new RegExp(`^variante\\s+${targetVariantNumber}\\b`, 'i').test(rawName)
            ? rawName
            : /^variante\b/i.test(rawName)
              ? `Variante ${targetVariantNumber}: ${rawName.replace(/^variante\s*\d*\s*[:.-]?\s*/i, '')}`
              : `Variante ${targetVariantNumber}: ${rawName}`;
          precomputedVariant = boardStateToLockedGeminiScenario(compiledRondoBoard, {
            nombre: variantTitle,
            descripcion:
              rawCandidate.descripcion?.trim() ||
              cleanPrompt ||
              `Variante ${targetVariantNumber} sobre ${activeVariantAnchor.title}`,
            tacticalPrompt: variantDirectiveText || undefined,
          });
        }

        const stackedResult = appendVariantToExerciseResponse(
          result,
          data,
          activeVariantAnchor,
          targetVariantNumber,
          cleanPrompt,
          precomputedVariant
        );
        const appendedIdx = Math.max(1, stackedResult.escenarios.length - 1);
        setResult(stackedResult);
        setVariantCount(Math.max(0, stackedResult.escenarios.length - 1));
        setActiveScenarioIndex(appendedIdx);
        const generatedScenario = stackedResult.escenarios[appendedIdx];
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
        showTimedToast(
          `Variante ${appendedIdx} añadida (${stackedResult.escenarios.length} escenarios · Base y variantes previas intactas)`
        );
      } else {
        variantCycleRef.current = 0;
        const methodologyCtx: VariantMethodologyContext = {
          coachProfile,
          selectedMaterials,
          modalidad: promptOverrides.modalidad,
          espacio: promptOverrides.espacio,
          objetivoTactico,
          dtRulesText: dtRules,
          basePrompt: cleanPrompt || prompt.trim(),
          variantCycleIndex: 0,
        };

        const mappedScenarios = data.escenarios.map((esc, idx) => {
          const isolated = JSON.parse(JSON.stringify(esc)) as GeminiScenario;
          return {
            ...applySpaceSelectionToScenario(isolated, promptOverrides.espacio, promptOverrides.modalidad, {
              currentPitchMode: pitchMode,
              promptText:
                idx === 0
                  ? cleanPrompt || prompt
                  : `${isolated.nombre || ''} ${isolated.descripcion || ''}`.trim() || cleanPrompt || prompt,
            }),
            tacticalPrompt:
              idx === 0
                ? cleanPrompt || prompt.trim() || isolated.tacticalPrompt || undefined
                : `${isolated.nombre || ''} ${isolated.descripcion || ''}`.trim() ||
                  isolated.tacticalPrompt ||
                  undefined,
          };
        });

        let baseCompiled: BoardState | null = null;
        if (mappedScenarios[0]) {
          baseCompiled = compileAiScenarioToBoardState(
            JSON.parse(JSON.stringify(mappedScenarios[0])) as GeminiScenario,
            {
              activePitchMode: pitchMode,
              isPitchFlipped: Boolean(isPitchFlipped),
              tacticalPrompt: mappedScenarios[0].tacticalPrompt,
              teamAppearance,
              coachProfile,
            }
          );
        }

        const processedScenarios = mappedScenarios.map((esc, idx) => {
          if (idx === 1 && mappedScenarios[0] && baseCompiled) {
            return ensureDistinctUnlockedVariant(
              JSON.parse(JSON.stringify(mappedScenarios[0])) as GeminiScenario,
              JSON.parse(JSON.stringify(esc)) as GeminiScenario,
              JSON.parse(JSON.stringify(baseCompiled)) as BoardState,
              {
                activePitchMode: pitchMode,
                isPitchFlipped: Boolean(isPitchFlipped),
                teamAppearance,
                coachProfile,
                methodologyContext: methodologyCtx,
              }
            );
          }
          return JSON.parse(JSON.stringify(esc)) as GeminiScenario;
        });

        const processedResult: GeminiExerciseResponse = {
          ...data,
          escenarios: processedScenarios,
        };
        setResult(processedResult);
        setVariantCount(Math.max(0, processedScenarios.length - 1));
        setActiveScenarioIndex(0);
        setEditingVariantIndex(null);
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
      aria-hidden={!isOpen}
      className={`fixed inset-y-0 right-0 lg:static z-40 w-full sm:w-[390px] lg:w-[370px] xl:w-[410px] shrink-0 bg-slate-900 border-l border-slate-800 flex-col h-full shadow-2xl ${
        isOpen ? 'flex' : 'hidden'
      }`}
    >
      {/* Header */}
      <div className="shrink-0 px-3 sm:px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-950/70">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="w-8 h-8 shrink-0 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-sm font-bold text-white leading-tight truncate">
                Asistente Metodológico
              </h2>
              {editingVariantIndex !== null && result?.escenarios[editingVariantIndex] && (
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-indigo-500/25 border border-indigo-400/60 text-indigo-200 text-[10px] font-extrabold uppercase tracking-wide shrink-0"
                  title={`Editando ${result.escenarios[editingVariantIndex].nombre} (Base intacta)`}
                >
                  <Pencil className="w-2.5 h-2.5" />
                  Editando variante
                </span>
              )}
            </div>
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

        <div className="flex items-center gap-1.5 shrink-0">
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
            aria-label="Ocultar panel de Asistente Metodológico IA (conserva la sesión)"
            className="min-w-[36px] min-h-[36px] p-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 flex items-center justify-center touch-manipulation"
            title="Ocultar panel (conserva la sesión)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Compact Mobile/Tablet Pitch Inspection Bar */}
      <div className="lg:hidden shrink-0 px-3 py-1.5 border-b border-slate-800 bg-slate-900/95 flex items-center justify-between gap-2">
        <span className="min-w-0 flex-1 text-[11px] truncate text-slate-300">
          {editingVariantIndex !== null && result?.escenarios[editingVariantIndex] ? (
            <span className="font-bold text-indigo-300">
              Variante activa: {result.escenarios[editingVariantIndex].nombre}
            </span>
          ) : result?.escenarios[activeScenarioIndex] ? (
            <span className="font-semibold text-emerald-300">
              Escenario: {result.escenarios[activeScenarioIndex].nombre}
            </span>
          ) : (
            <span className="text-slate-400">Tu sesión se conserva al volver a la cancha</span>
          )}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Ver cancha sin perder la sesión del Asistente IA"
          className={`shrink-0 whitespace-nowrap min-h-[36px] px-3 py-1 rounded-lg border text-xs font-bold flex items-center gap-1.5 touch-manipulation transition-colors ${
            editingVariantIndex !== null
              ? 'bg-indigo-600/30 hover:bg-indigo-600/45 border-indigo-400/70 text-indigo-100'
              : 'bg-sky-600/25 hover:bg-sky-600/40 border-sky-400/60 text-sky-200'
          }`}
        >
          <Eye className="w-3.5 h-3.5 shrink-0" />
          <span>Ver cancha</span>
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-3">
        {editingVariantIndex !== null && result?.escenarios[editingVariantIndex] && (
          <div className="sticky top-0 z-30 -mx-3 -mt-3 px-3 py-2 bg-indigo-950 border-b border-indigo-400/80 text-indigo-100 shadow-lg shadow-slate-950 flex items-center justify-between gap-1.5 sm:gap-2">
            <div className="flex items-center gap-1.5 sm:gap-2 flex-1 min-w-0">
              <Pencil className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
              <div className="min-w-0 flex-1">
                <span
                  className="block text-[11px] font-extrabold text-indigo-100 truncate"
                  title={`Editando variante: ${result.escenarios[editingVariantIndex].nombre}`}
                >
                  Editando variante: {result.escenarios[editingVariantIndex].nombre}
                </span>
                <span className="block text-[10px] text-indigo-200/90 leading-tight truncate sm:whitespace-normal">
                  <span className="sm:hidden">Solo modifica esta variante (Base intacta)</span>
                  <span className="hidden sm:inline">
                    Cambios manuales y pedidos IA solo modifican esta variante (Base intacta).
                  </span>
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingVariantIndex(null);
                showTimedToast('Edición de variante finalizada');
              }}
              className="shrink-0 whitespace-nowrap min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 border border-emerald-300 text-slate-950 text-[11px] font-extrabold touch-manipulation transition-colors"
            >
              Finalizar
            </button>
          </div>
        )}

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
              {((editingVariantIndex !== null && prompt.trim().length > 0) ||
                (onApplyVoiceTactics &&
                  (parsedVoice?.hasRecognizedTokens || prompt.trim().length > 4))) && (
                <button
                  type="button"
                  onClick={handleApplyVoiceDirectly}
                  disabled={loading}
                  title={
                    editingVariantIndex !== null
                      ? 'Aplicar instrucción incremental con IA sobre la variante activa'
                      : 'Mapear tokens detectados directamente a la pizarra sin intervención manual'
                  }
                  className={`px-2.5 py-1 rounded-lg text-white text-[11px] font-bold flex items-center gap-1 touch-manipulation disabled:opacity-50 ${
                    editingVariantIndex !== null
                      ? 'bg-indigo-600 hover:bg-indigo-500'
                      : 'bg-emerald-600 hover:bg-emerald-500'
                  }`}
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
            ref={promptTextareaRef}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder={
              editingVariantIndex !== null
                ? 'Indica qué ajustar sobre esta variante (ej: agrega un remate al arco en el último paso, mueve a C1 más arriba...) y pulsa Aplicar...'
                : isVariantMode
                  ? 'Describe la variante sobre esta base (puedes crear Variante 1, 2, 3... manteniendo la estructura fija en cancha)...'
                  : 'Describe el ejercicio que buscas (ej: "Rondo 4vs2 con un comodín por dentro"), reglas especiales o instrucciones sobre imagen/boceto...'
            }
            className={`w-full bg-slate-950 border focus:outline-none rounded-xl p-2.5 text-xs text-slate-100 placeholder:text-slate-400 resize-none ${
              editingVariantIndex !== null
                ? 'border-indigo-500/75 focus:border-indigo-400'
                : isVariantMode
                  ? 'border-amber-500/70 focus:border-amber-400'
                  : 'border-slate-700 focus:border-emerald-500'
            }`}
          />

          {/* Optional Variant Toggle (cleanly appends variant intent to prompt without touching tactical engines) */}
          {editingVariantIndex === null && !isVariantMode && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/75 border border-slate-800">
              <div className="min-w-0 flex-1">
                <span className="block text-[11px] font-semibold text-slate-200 truncate">
                  Incluir variante
                </span>
                <span className="block text-[10px] text-slate-400 truncate">
                  Anexa pedido de variante progresiva al generar
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={includeVariantInPrompt}
                aria-label="Incluir variante progresiva al generar"
                onClick={() => setIncludeVariantInPrompt((v) => !v)}
                className={`shrink-0 relative inline-flex h-6 w-11 items-center rounded-full border transition-colors touch-manipulation ${
                  includeVariantInPrompt
                    ? 'bg-emerald-600 border-emerald-400'
                    : 'bg-slate-800 border-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    includeVariantInPrompt ? 'translate-x-5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          )}

          {/* Anchored Base Exercise Lock Switch (Tablet & Desktop Touch-Friendly) */}
          <div data-tour-step="6">
            {isVariantMode && anchoredScenario ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-950/60 border border-amber-500/60 text-amber-200">
                  <div className="flex items-center gap-2 min-w-0">
                    <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="text-[11px] font-bold truncate">
                      Base anclada: {anchoredScenario.title} — Añadir Variante{' '}
                      {Math.max(1, result?.escenarios?.length ?? variantCount + 1)}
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
                {(result?.escenarios?.length ?? 0) >= 1 &&
                  (result?.escenarios?.length ?? 0) < 1 + MAX_ACCUMULATED_VARIANTS && (
                    <button
                      type="button"
                      onClick={handleStartNewVariant}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl border bg-emerald-700/25 hover:bg-emerald-700/40 border-emerald-500/65 text-emerald-100 text-xs font-bold flex items-center justify-center gap-1.5 touch-manipulation transition-colors"
                    >
                      <Plus className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>
                        + Añadir Variante {Math.max(1, result?.escenarios?.length ?? variantCount + 1)}
                      </span>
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
                <span>Anclar ejercicio actual como Base</span>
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
              className={`flex-1 min-h-[44px] py-2.5 px-4 rounded-xl disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg touch-manipulation ${
                editingVariantIndex !== null
                  ? 'bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 shadow-indigo-950/50'
                  : 'bg-gradient-to-r from-emerald-700 to-teal-700 hover:from-emerald-600 hover:to-teal-600 shadow-emerald-950/50'
              }`}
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
              ) : editingVariantIndex !== null ? (
                <>
                  <Wand2 className="w-4 h-4" />
                  <span>Aplicar a la variante</span>
                </>
              ) : isVariantMode && anchoredScenario ? (
                <>
                  <Plus className="w-4 h-4" />
                  <span>
                    Generar Variante {Math.max(1, result?.escenarios?.length ?? variantCount + 1)}
                  </span>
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
                const isActiveCard = idx === activeScenarioIndex && (isVariantMode || idx >= 1);
                const isBeingEdited = editingVariantIndex === idx && idx >= 1;
                return (
                <div
                  key={idx}
                  className={`bg-slate-950 border rounded-xl p-2.5 space-y-2 transition-colors ${
                    isBeingEdited
                      ? 'border-indigo-500/85 ring-1 ring-indigo-500/40'
                      : isActiveCard
                        ? 'border-amber-500/80 ring-1 ring-amber-500/30'
                        : 'border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                      <span className="text-xs font-bold text-white leading-snug">{esc.nombre}</span>
                      {isBeingEdited ? (
                        <span className="shrink-0 px-1.5 py-0.5 rounded bg-indigo-500/25 border border-indigo-400/60 text-indigo-200 text-[9px] font-extrabold uppercase">
                          Editando variante
                        </span>
                      ) : isActiveCard ? (
                        <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[9px] font-extrabold uppercase">
                          Activa
                        </span>
                      ) : null}
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 uppercase font-semibold shrink-0">
                      {esc.tipoCancha}
                      {esc.dividirEnTercios ? ' + 3 Zonas' : ''} • {esc.fotogramas.length} pasos
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {esc.descripcion}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleLoadScenarioCard(esc, idx)}
                      className="flex-1 min-w-[140px] min-h-[40px] px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 touch-manipulation"
                    >
                      <PlayCircle className="w-4 h-4 shrink-0" />
                      <span>Cargar en Pizarra</span>
                    </button>
                    {idx === 1 && !isVariantMode && (
                      <button
                        type="button"
                        onClick={handleRegenerateVariantOnly}
                        aria-label="Cambiar solo esta variante manteniendo la base intacta"
                        title="Otra Variante (mantiene la Base intacta)"
                        className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/50 text-amber-200 text-[11px] font-bold flex items-center justify-center gap-1 touch-manipulation shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-amber-300" />
                        <span className="hidden sm:inline">Otra</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSaveScenario(esc)}
                      aria-label={`Guardar escenario ${esc.nombre} en Biblioteca`}
                      title="Guardar en Biblioteca"
                      className="min-h-[40px] min-w-[40px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1 touch-manipulation shrink-0"
                    >
                      <BookmarkPlus className="w-4 h-4 text-sky-400" />
                    </button>
                  </div>
                  {idx >= 1 && (
                    <button
                      type="button"
                      onClick={() => handleToggleEditVariant(esc, idx)}
                      aria-pressed={isBeingEdited}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-lg border text-xs flex items-center justify-center gap-1.5 touch-manipulation transition-colors ${
                        isBeingEdited
                          ? 'bg-emerald-500 hover:bg-emerald-400 border-emerald-300 text-slate-950 font-extrabold shadow-md shadow-emerald-950/50'
                          : 'bg-indigo-600/15 hover:bg-indigo-600/30 border-indigo-500/50 text-indigo-200 font-bold'
                      }`}
                    >
                      {isBeingEdited ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <Pencil className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {isBeingEdited
                          ? 'Guardar y finalizar edición'
                          : 'Editar esta variante'}
                      </span>
                    </button>
                  )}
                </div>
                );
              })}

              {/* Deterministic Cumulative Variant Append CTA (always visible when Base exists) */}
              {result.escenarios.length >= 1 && (
                <button
                  type="button"
                  onClick={handleStartNewVariant}
                  disabled={loading || result.escenarios.length >= 1 + MAX_ACCUMULATED_VARIANTS}
                  aria-label={`Añadir Variante ${result.escenarios.length} manteniendo la Base y variantes previas intactas`}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-emerald-700/20 hover:bg-emerald-700/35 disabled:opacity-45 border border-emerald-500/60 text-emerald-200 text-xs font-bold flex items-center justify-center gap-1.5 touch-manipulation transition-colors"
                >
                  <Plus className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    {result.escenarios.length >= 1 + MAX_ACCUMULATED_VARIANTS
                      ? `Máximo de ${MAX_ACCUMULATED_VARIANTS} variantes alcanzado`
                      : `+ Añadir Variante ${result.escenarios.length}`}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};

export const AiAssistantPanel = React.memo(AiAssistantPanelInner);
AiAssistantPanel.displayName = 'AiAssistantPanel';
