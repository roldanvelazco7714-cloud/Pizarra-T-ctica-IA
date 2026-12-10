import {
  AnimationFrame,
  BoardState,
  EquipmentType,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchZone,
  TeamId,
} from '../types/tactical';
import { clampNormX, clampNormY } from '../utils/coordinates';
import { isHalfOrAreaMode } from '../utils/pitchOverlays';
import { sanitizeBoardState } from '../engine/polygonValidation';
import {
  TacticalLaneNumber,
  TacticalStructureKind,
  TacticalWingerMode,
  getTacticalLaneSpec,
  isTeamAAttackingLeft,
  sanitizeAiPlayerName,
} from '../engine/aiScenarioMapper';
import {
  TacticalFullbackMode,
  TacticalIntentAnalysis,
  detectTacticalIntentFromPrompt,
  resolveTeamCollisionsOnFrames,
} from '../engine/tacticalValidationLayer';

export type IncrementalVoiceOperation =
  | {
      kind: 'change_dorsal';
      team: TeamId;
      fromDorsal: number;
      toDorsal: number;
    }
  | {
      kind: 'move_player_to_lane';
      team: TeamId;
      dorsal: number;
      laneNumber: TacticalLaneNumber;
      zoneX?: 'defensa' | 'medio' | 'ataque';
    }
  | {
      kind: 'set_wingers_mode';
      team: TeamId;
      mode: TacticalWingerMode;
    }
  | {
      kind: 'set_fullbacks_mode';
      team: TeamId;
      mode: TacticalFullbackMode;
    }
  | {
      kind: 'apply_midfield_structure';
      team: TeamId;
      structure: TacticalStructureKind;
    }
  | {
      kind: 'add_equipment';
      eqType: EquipmentType;
      count: number;
      laneNumber?: TacticalLaneNumber;
    }
  | {
      kind: 'remove_equipment';
      eqType: EquipmentType;
    };

export interface ParsedVoiceTactics {
  rawTranscript: string;
  pitchMode: PitchMode;
  dividirEnTercios?: boolean;
  modalidadLabel: 'Fútbol 11' | 'Fútbol 9';
  teamACount: number;
  teamBCount: number;
  jokerCount: number;
  cantidadJugadoresLabel: string;
  espacioLabel: string;
  objetivoTactico: string;
  materiales: EquipmentType[];
  materialesLabels: string[];
  reglasDeProvocacion: string[];
  hasRecognizedTokens: boolean;
  isIncrementalEdit: boolean;
  incrementalOps: IncrementalVoiceOperation[];
}

function parseLaneFromClause(clause: string): TacticalLaneNumber | undefined {
  const numMatch = clause.match(/carril\s*(?:n[uú]mero\s*)?(1|2|3|4|5)\b/i);
  if (numMatch) {
    return Number(numMatch[1]) as TacticalLaneNumber;
  }
  if (/carril\s*externo\s*derech[oa]|banda\s*derecha|por\s+afuera\s+(?:a\s+la\s+|por\s+)?derecha/i.test(clause)) {
    return 1;
  }
  if (/carril\s*intern[oa]\s*derech[oa]|half[\s-]*space\s*derech[oa]|interior\s*derech[oa]/i.test(clause)) {
    return 2;
  }
  if (/carril\s*central|por\s+el\s+centro|eje\s*central/i.test(clause)) {
    return 3;
  }
  if (/carril\s*intern[oa]\s*izquierd[oa]|half[\s-]*space\s*izquierd[oa]|interior\s*izquierd[oa]/i.test(clause)) {
    return 4;
  }
  if (/carril\s*externo\s*izquierd[oa]|banda\s*izquierda|por\s+afuera\s+(?:a\s+la\s+|por\s+)?izquierda/i.test(clause)) {
    return 5;
  }
  return undefined;
}

function parseRoleDorsalFromClause(clause: string): number | null {
  const hashMatch = clause.match(/#(\d{1,2})\b/);
  if (hashMatch) return Number(hashMatch[1]);

  const labeledMatch = clause.match(/\b(?:dorsal|jugador|rival|al)\s+#?(\d{1,2})\b/i);
  if (labeledMatch) return Number(labeledMatch[1]);

  if (/lateral\s*derech[oa]/i.test(clause)) return 4;
  if (/lateral\s*izquierd[oa]/i.test(clause)) return 3;
  if (/(?:primer\s+central|central\s*derech[oa])/i.test(clause)) return 2;
  if (/(?:segundo\s+central|central\s*izquierd[oa])/i.test(clause)) return 6;
  if (/(?:volante\s*central|pivote\s*central|eje|\bcinco\b)/i.test(clause)) return 5;
  if (/interior\s*derech[oa]/i.test(clause)) return 8;
  if (/(?:enganche|mediapunta|interior\s*izquierd[oa])/i.test(clause)) return 10;
  if (/extremo\s*derech[oa]/i.test(clause)) return 7;
  if (/extremo\s*izquierd[oa]/i.test(clause)) return 11;
  if (/(?:centrodelantero|centro\s+delantero|\bnueve\b|punta\b)/i.test(clause)) return 9;
  if (/(?:arquero|portero|arquer[oa])/i.test(clause)) return 1;
  return null;
}

function parseEquipmentFromClause(clause: string): EquipmentType | null {
  if (/\bconos?\b/i.test(clause)) return 'cono';
  if (/\b(?:platos?|setas?|chinos?|tortuguitas?)\b/i.test(clause)) return 'plato';
  if (/\b(?:pelotas?|bal[oó]n(?:es)?)\b/i.test(clause)) return 'pelota';
  if (/\b(?:mini\s*arcos?|arcos?|porter[ií]as?)\b/i.test(clause)) return 'arco';
  if (/\bvallas?\b/i.test(clause)) return 'valla';
  if (/\bescaleras?\b/i.test(clause)) return 'escalera';
  if (/\b(?:picas?|estacas?|mu[ñn]ecos?)\b/i.test(clause)) return 'estaca';
  return null;
}

function parseZoneXHint(clause: string): 'defensa' | 'medio' | 'ataque' | undefined {
  if (/\b(?:defensa|atr[aá]s|salida|propia)\b/i.test(clause)) return 'defensa';
  if (/\b(?:medio|mitad|creaci[oó]n|entre\s+l[ií]neas)\b/i.test(clause)) return 'medio';
  if (/\b(?:ataque|arriba|finalizaci[oó]n|[aá]rea)\b/i.test(clause)) return 'ataque';
  return undefined;
}

function parseIncrementalOperations(cleanTranscript: string): {
  isIncrementalEdit: boolean;
  incrementalOps: IncrementalVoiceOperation[];
} {
  const lower = cleanTranscript.toLowerCase();
  const hasKeepBaseDirective =
    /(mantener\s+(?:la\s+)?base|conserva(?:r)?\s+(?:la\s+)?base|sin\s+mover\s+el\s+resto|dejar\s+(?:el\s+)?resto\s+igual)/i.test(
      lower
    );

  const incrementalOps: IncrementalVoiceOperation[] = [];
  const clauses = cleanTranscript
    .split(
      /[,.;\n]+|\s+(?:y|e|con)\s+(?=(?:mueve|mover|lleva|llevar|ubica|ubicar|pone|poner|coloca|colocar|cambia|cambiar|reemplaza|reemplazar|agrega|agregar|a[ñn]ade|a[ñn]adir|quita|quitar|saca|sacar|elimina|eliminar|extremos?|laterales?|#?3\s*(?:y|e)\s*#?4|#?4\s*(?:y|e)\s*#?3|#?7\s*(?:y|e)\s*#?11|#?11\s*(?:y|e)\s*#?7|#\d)\b)/i
    )
    .map((c) => c.trim())
    .filter(Boolean);

  for (const clause of clauses) {
    const team: TeamId = /\b(?:rival|equipo\s*b|rojos?)\b/i.test(clause) ? 'B' : 'A';

    // 1. Cambiar / reemplazar dorsal
    const dorsalSwapMatch = clause.match(
      /(?:cambia(?:r)?|reemplaza(?:r)?|sustitui(?:r)?|intercambia(?:r)?)\s+(?:el\s+)?(?:rival\s+)?(?:dorsal\s+|#|n[uú]mero\s+|al\s+)?(\d{1,2})\s+(?:por|con|a)\s+(?:el\s+)?(?:dorsal\s+|#|n[uú]mero\s+)?(\d{1,2})\b(?!\s*carril)/i
    );
    if (dorsalSwapMatch) {
      const fromDorsal = Math.max(1, Math.min(99, parseInt(dorsalSwapMatch[1], 10)));
      const toDorsal = Math.max(1, Math.min(99, parseInt(dorsalSwapMatch[2], 10)));
      if (fromDorsal !== toDorsal) {
        incrementalOps.push({
          kind: 'change_dorsal',
          team,
          fromDorsal,
          toDorsal,
        });
      }
      continue;
    }

    // 2a. Laterales invertidos ("3 y 4 a carriles internos" / "laterales por dentro" / "laterales abiertos")
    if (
      /(?:#?(?:3\s*(?:y|e)\s*#?4|4\s*(?:y|e)\s*#?3)|laterales?)[^.\n]*(?:carril(?:es)?\s*intern[oa]s?|por\s+dentro|intern[oa]s?|cerrad[oa]s?|invertid[oa]s?|half[\s-]*spaces?|abiert[oa]s?|carril(?:es)?\s*extern[oa]s?|por\s+(?:fuera|afuera)|amplitud|banda)|\binvertir\s+(?:a\s+los\s+)?laterales?\b/i.test(
        clause
      )
    ) {
      const mode: TacticalFullbackMode =
        /(?:abiert[oa]s?|carril(?:es)?\s*extern[oa]s?|por\s+(?:fuera|afuera)|amplitud|banda)/i.test(
          clause
        )
          ? 'externo'
          : 'interno';
      incrementalOps.push({ kind: 'set_fullbacks_mode', team, mode });
      continue;
    }

    // 2b. Extremos por dentro ("7 y 11 a carriles internos" / "extremos cerrados") vs por fuera ("7 y 11 abiertos")
    if (
      /(?:extremos?|#?(?:7\s*(?:y|e)\s*#?11|11\s*(?:y|e)\s*#?7))[^.\n]*(?:carril(?:es)?\s*intern[oa]s?|por\s+dentro|cerrad[oa]s?|half[\s-]*spaces?|amplitud|abiert[oa]s?|carril(?:es)?\s*extern[oa]s?|por\s+(?:fuera|afuera)|banda|pegad[oa]s?\s+a\s+(?:la\s+)?banda)/i.test(
        clause
      )
    ) {
      const mode: TacticalWingerMode =
        /(?:abiert[oa]s?|carril(?:es)?\s*extern[oa]s?|por\s+(?:fuera|afuera)|amplitud|banda|pegad[oa]s?\s+a\s+(?:la\s+)?banda)/i.test(
          clause
        )
          ? 'amplitud'
          : 'interno';
      incrementalOps.push({ kind: 'set_wingers_mode', team, mode });
      continue;
    }

    // 3. Agregar / quitar conos o materiales sin tocar el resto
    const eqType = parseEquipmentFromClause(clause);
    if (eqType && /(?:quita|quitar|saca|sacar|elimina|eliminar|borra|borrar)/i.test(clause)) {
      incrementalOps.push({ kind: 'remove_equipment', eqType });
      continue;
    }
    if (eqType && /(?:agrega|agregar|a[ñn]ade|a[ñn]adir|coloca|colocar|pone|poner|suma|sumar)/i.test(clause)) {
      const countMatch = clause.match(/(\d{1,2})\s+(?:conos?|platos?|setas?|tortuguitas?|pelotas?|bal[oó]n(?:es)?|vallas?|escaleras?|picas?|estacas?|arcos?)/i);
      const count = countMatch ? Math.max(1, Math.min(8, parseInt(countMatch[1], 10))) : 1;
      const laneNumber = parseLaneFromClause(clause);
      incrementalOps.push({
        kind: 'add_equipment',
        eqType,
        count,
        ...(laneNumber !== undefined ? { laneNumber } : {}),
      });
      continue;
    }

    // 4. Mover jugador / dorsal específico a un carril 1..5
    const laneNumber = parseLaneFromClause(clause);
    const dorsal = parseRoleDorsalFromClause(clause);
    if (
      laneNumber !== undefined &&
      dorsal !== null &&
      /(?:mueve|mover|lleva|llevar|ubica|ubicar|pone|poner|coloca|colocar|pasa|pasar|cierra|cerrar|abre|abrir|manda|mandar)/i.test(
        clause
      )
    ) {
      const zoneX = parseZoneXHint(clause);
      incrementalOps.push({
        kind: 'move_player_to_lane',
        team,
        dorsal,
        laneNumber,
        ...(zoneX ? { zoneX } : {}),
      });
      continue;
    }
  }

  // 5. Ajuste incremental de estructura sobre base existente
  if (hasKeepBaseDirective && incrementalOps.length === 0) {
    const intent = detectTacticalIntentFromPrompt(cleanTranscript);
    if (intent.structure !== 'generic') {
      incrementalOps.push({
        kind: 'apply_midfield_structure',
        team: 'A',
        structure: intent.structure,
      });
    }
    if (intent.fullbackModeExplicit) {
      incrementalOps.push({
        kind: 'set_fullbacks_mode',
        team: 'A',
        mode: intent.fullbackMode,
      });
    }
    if (intent.wingerModeExplicit || intent.wingerMode === 'interno') {
      incrementalOps.push({
        kind: 'set_wingers_mode',
        team: 'A',
        mode: intent.wingerMode,
      });
    }
  }

  return {
    isIncrementalEdit: hasKeepBaseDirective || incrementalOps.length > 0,
    incrementalOps,
  };
}

const MATERIAL_PATTERNS: Array<{ type: EquipmentType; label: string; regex: RegExp }> = [
  { type: 'cono', label: 'Conos', regex: /\bconos?\b/i },
  { type: 'plato', label: 'Platos', regex: /\bplatos?\b|\bsetas?\b|\bchinos?\b/i },
  { type: 'pelota', label: 'Pelotas', regex: /\bpelotas?\b|\bbal[oó]n(?:es)?\b/i },
  { type: 'arco', label: 'Arcos móviles', regex: /\barcos?\b|\bporter[ií]as?\b|\bmini\s*arcos?\b/i },
  { type: 'valla', label: 'Vallas', regex: /\bvallas?\b/i },
  { type: 'escalera', label: 'Escaleras', regex: /\bescaleras?\b/i },
  { type: 'estaca', label: 'Picas / Estacas', regex: /\bpicas?\b|\bestacas?\b|\bmu[ñn]ecos?\b/i },
];

const OBJECTIVE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Presión alta y recuperación tras pérdida', regex: /presi[oó]n\s*alta|pressing|recuperaci[oó]n/i },
  { label: 'Salida de balón y progresión', regex: /salida\s*de\s*bal[oó]n|inicio|progresi[oó]n/i },
  { label: 'Transición ofensiva / contraataque', regex: /transici[oó]n|contraataque|contragolpe/i },
  { label: 'Finalización y centros al área', regex: /finalizaci[oó]n|definici[oó]n|remate|centros/i },
  { label: 'Conservación y rondo posicional', regex: /rondo|conservaci[oó]n|posesi[oó]n|juego\s*de\s*posici[oó]n/i },
  { label: 'Basculación defensiva y bloque medio', regex: /basculaci[oó]n|bloque\s*(?:bajo|medio)|defensiv/i },
];

/**
 * Deterministic Spanish NLP tactical parser (Directive 7).
 * Extracts pitch mode, player counts, dimensions, equipment, objective, and
 * provocation rules from real-time voice transcripts.
 */
export function parseTacticalVoiceCommand(transcript: string): ParsedVoiceTactics {
  const clean = (transcript || '').trim();
  const lower = clean.toLowerCase();
  let tokenHits = 0;

  // 1. Pitch mode, 5-lane layout & thirds overlays
  let pitchMode: PitchMode = 'f11';
  let modalidadLabel: 'Fútbol 11' | 'Fútbol 9' = 'Fútbol 11';
  const hasHalfPitch = /media\s*cancha|medio\s*campo/i.test(lower);
  const hasFiveLanes = /(?:5|cinco|4|cuatro)\s*carriles|\bcarriles\s*t[aá]cticos/i.test(lower);
  const hasThirds = /\btercios?\b|\b(?:3|tres)\s*zonas\b/i.test(lower);

  if (/\bf[uú]tbol\s*9\b|\bf9\b/i.test(lower)) {
    pitchMode = 'f9';
    modalidadLabel = 'Fútbol 9';
    tokenHits++;
  } else if (hasHalfPitch && hasFiveLanes) {
    pitchMode = 'media_carriles';
    tokenHits += 2;
  } else if (hasHalfPitch) {
    pitchMode = 'media';
    tokenHits++;
  } else if (hasFiveLanes) {
    pitchMode = 'f11_carriles';
    tokenHits++;
  } else if (/campo\s*liso|espacio\s*reducido|rondo/i.test(lower)) {
    pitchMode = 'liso';
    tokenHits++;
  } else if (/\bf[uú]tbol\s*11\b|\bf11\b/i.test(lower)) {
    pitchMode = 'f11';
    tokenHits++;
  }

  // 2. Player counts (e.g. "6v6", "5 contra 5", "4 vs 4 + 2 comodines")
  let teamACount = pitchMode === 'f9' ? 9 : 6;
  let teamBCount = pitchMode === 'f9' ? 9 : 6;
  let jokerCount = 0;

  const vsMatch = lower.match(/(\d{1,2})\s*(?:v|vs|contra|por)\s*(\d{1,2})/);
  if (vsMatch) {
    teamACount = Math.max(1, Math.min(11, parseInt(vsMatch[1], 10)));
    teamBCount = Math.max(1, Math.min(11, parseInt(vsMatch[2], 10)));
    tokenHits++;
  }

  const jokerMatch = lower.match(/(\d{1,2})\s*comod[ií]n(?:es)?/);
  if (jokerMatch) {
    jokerCount = Math.max(0, Math.min(4, parseInt(jokerMatch[1], 10)));
    tokenHits++;
  }

  const cantidadJugadoresLabel = `${teamACount}v${teamBCount}${
    jokerCount > 0 ? ` + ${jokerCount} comodín${jokerCount > 1 ? 'es' : ''}` : ''
  }`;

  // 3. Space / Dimensions (e.g. "20x30", "30 por 40 metros", "media cancha", "5 carriles", "3 zonas")
  let espacioLabel =
    pitchMode === 'media' || pitchMode === 'media_carriles'
      ? 'Media cancha'
      : 'Cancha completa';
  const dimMatch = lower.match(/(\d{2,3})\s*(?:x|por)\s*(\d{2,3})(?:\s*m(?:etros)?)?/);
  if (dimMatch) {
    espacioLabel = `${dimMatch[1]}x${dimMatch[2]} metros`;
    tokenHits++;
  } else if (hasFiveLanes && hasThirds && !hasHalfPitch) {
    espacioLabel = 'Fútbol 11 (5 Carriles + 3 Zonas)';
    tokenHits++;
  } else if (hasHalfPitch && hasFiveLanes) {
    espacioLabel = 'Media Cancha (5 Carriles)';
  } else if (hasFiveLanes) {
    espacioLabel = 'Fútbol 11 (5 Carriles)';
  } else if (hasThirds) {
    espacioLabel = '3 Zonas Tácticas (Tercios)';
    tokenHits++;
  } else if (/espacio\s*reducido/i.test(lower)) {
    espacioLabel = 'Espacio reducido (30x25m)';
    tokenHits++;
  } else if (/zona\s*de\s*finalizaci[oó]n/i.test(lower)) {
    espacioLabel = 'Área + zona de finalización';
    tokenHits++;
  }

  // 4. Tactical objective
  let objetivoTactico = 'Trabajo táctico integrado';
  for (const obj of OBJECTIVE_PATTERNS) {
    if (obj.regex.test(lower)) {
      objetivoTactico = obj.label;
      tokenHits++;
      break;
    }
  }

  // 5. Materials
  const materiales: EquipmentType[] = [];
  const materialesLabels: string[] = [];
  for (const mat of MATERIAL_PATTERNS) {
    if (mat.regex.test(lower)) {
      materiales.push(mat.type);
      materialesLabels.push(mat.label);
      tokenHits++;
    }
  }
  if (materiales.length === 0) {
    materiales.push('pelota', 'plato');
    materialesLabels.push('Pelotas', 'Platos');
  }

  // 6. Provocation rules
  const reglasDeProvocacion: string[] = [];
  const touchMatch = lower.match(/(?:m[aá]ximo|a)\s*(\d)\s*toques?/);
  if (touchMatch) {
    reglasDeProvocacion.push(`Máximo ${touchMatch[1]} toque(s) por jugador.`);
    tokenHits++;
  }
  if (/un\s*toque|1\s*toque/i.test(lower) && !touchMatch) {
    reglasDeProvocacion.push('Juego a 1 toque obligatorio.');
    tokenHits++;
  }
  if (/gol\s*(?:vale\s*)?doble/i.test(lower)) {
    reglasDeProvocacion.push('Gol tras tercer hombre o centro vale doble.');
    tokenHits++;
  }
  if (/sin\s*devoluci[oó]n/i.test(lower)) {
    reglasDeProvocacion.push('Prohibido devolver el balón al pasador inmediato.');
    tokenHits++;
  }
  if (/tras\s*p[eé]rdida|5\s*segundos/i.test(lower)) {
    reglasDeProvocacion.push('Presión inmediata 5 segundos tras pérdida.');
    tokenHits++;
  }

  const { isIncrementalEdit, incrementalOps } = parseIncrementalOperations(clean);
  if (incrementalOps.length > 0) {
    tokenHits += incrementalOps.length;
  }

  return {
    rawTranscript: clean,
    pitchMode,
    dividirEnTercios: hasThirds,
    modalidadLabel,
    teamACount,
    teamBCount,
    jokerCount,
    cantidadJugadoresLabel,
    espacioLabel,
    objetivoTactico,
    materiales,
    materialesLabels,
    reglasDeProvocacion,
    hasRecognizedTokens: tokenHits > 0,
    isIncrementalEdit,
    incrementalOps,
  };
}

function resolveIncrementalTeamAttackingLeft(
  team: TeamId,
  baseState: BoardState
): boolean {
  const flipped = Boolean(baseState.isPitchFlipped);
  const frame0 = baseState.frames[0];
  if (!frame0) {
    return isTeamAAttackingLeft(baseState.pitchMode, flipped);
  }
  const players = frame0.jugadores.filter(
    (p) => p.equipo === team && p.rolEntidad !== 'staff'
  );
  const gk = players.find((p) => p.dorsal === 1);
  const out = players.filter((p) => p.dorsal !== 1);

  if (team === 'A') {
    if (isHalfOrAreaMode(baseState.pitchMode) && !flipped && gk && out.length > 0) {
      const avgOutX = out.reduce((acc, p) => acc + p.x, 0) / out.length;
      if (gk.x > avgOutX + 15) return true;
    }
    return isTeamAAttackingLeft(baseState.pitchMode, flipped);
  }

  if (gk && out.length > 0) {
    const avgOutX = out.reduce((acc, p) => acc + p.x, 0) / out.length;
    if (gk.x > avgOutX + 12) return true;
    if (gk.x < avgOutX - 12) return false;
  }
  return !isTeamAAttackingLeft(baseState.pitchMode, flipped);
}

function alignDoublePivotParallelOnFrames(
  workingFrames: AnimationFrame[],
  team: TeamId,
  attackingLeft: boolean,
  xBounds: { minX: number; maxX: number }
): void {
  const frame0 = workingFrames[0];
  if (!frame0) return;
  const p5 = frame0.jugadores.find((p) => p.equipo === team && p.dorsal === 5);
  const p8 = frame0.jugadores.find((p) => p.equipo === team && p.dorsal === 8);
  const targetY5 = attackingLeft ? 43.5 : 56.5;
  const targetY8 = attackingLeft ? 56.5 : 43.5;

  if (p5 && p8) {
    const avgX = Math.max(xBounds.minX, Math.min(xBounds.maxX, (p5.x + p8.x) / 2));
    const dx5 = avgX - p5.x;
    const dx8 = avgX - p8.x;
    const dy5 = targetY5 - p5.y;
    const dy8 = targetY8 - p8.y;
    for (const fg of workingFrames) {
      const fp5 = fg.jugadores.find((p) => p.id === p5.id);
      const fp8 = fg.jugadores.find((p) => p.id === p8.id);
      if (fp5) {
        fp5.x = clampNormX(Math.max(xBounds.minX, Math.min(xBounds.maxX, fp5.x + dx5)));
        fp5.y = clampNormY(fp5.y + dy5);
      }
      if (fp8) {
        fp8.x = clampNormX(Math.max(xBounds.minX, Math.min(xBounds.maxX, fp8.x + dx8)));
        fp8.y = clampNormY(fp8.y + dy8);
      }
    }
  }
}

function applyIncrementalOperationsToBoard(
  ops: ReadonlyArray<IncrementalVoiceOperation>,
  baseState: BoardState,
  intent: TacticalIntentAnalysis = detectTacticalIntentFromPrompt('')
): BoardState {
  const nextEquipment: PitchEquipment[] = baseState.equipment.map((eq) => ({ ...eq }));
  const nextFrames: AnimationFrame[] = baseState.frames.map((fg) => ({
    ...fg,
    jugadores: fg.jugadores.map((p) => ({ ...p })),
    pelotas: fg.pelotas.map((b) => ({ ...b })),
    flechas: fg.flechas.map((a) => ({ ...a })),
    zonas: fg.zonas.map((z) => ({
      ...z,
      ...(z.points ? { points: z.points.map((pt) => ({ ...pt })) } : {}),
    })),
    ...(fg.textos ? { textos: fg.textos.map((t) => ({ ...t })) } : {}),
  }));

  const resolveTeamXBounds = (team: TeamId): { minX: number; maxX: number } => {
    if (isHalfOrAreaMode(baseState.pitchMode)) {
      const attackingL = resolveIncrementalTeamAttackingLeft(team, {
        ...baseState,
        frames: nextFrames,
      });
      return attackingL ? { minX: 50, maxX: 90 } : { minX: 10, maxX: 50 };
    }
    const teamPlayers =
      nextFrames[0]?.jugadores.filter(
        (p) => p.equipo === team && p.rolEntidad !== 'staff'
      ) || [];
    const hasGk = teamPlayers.some((p) => p.dorsal === 1);
    if (hasGk && teamPlayers.every((p) => p.x <= 49)) {
      return { minX: 5, maxX: 48 };
    }
    if (hasGk && teamPlayers.every((p) => p.x >= 51)) {
      return { minX: 52, maxX: 95 };
    }
    return { minX: 4, maxX: 96 };
  };

  const shiftPlayerToLane = (
    team: TeamId,
    dorsal: number,
    laneNumber: TacticalLaneNumber,
    zoneX?: 'defensa' | 'medio' | 'ataque'
  ) => {
    const attackingLeft = resolveIncrementalTeamAttackingLeft(team, {
      ...baseState,
      frames: nextFrames,
    });
    const laneSpec = getTacticalLaneSpec(laneNumber, attackingLeft);
    const activeFrame =
      nextFrames[baseState.activeFrameIndex] || nextFrames[0];
    const refPlayer =
      nextFrames[0]?.jugadores.find(
        (p) => p.equipo === team && p.dorsal === dorsal && p.rolEntidad !== 'staff'
      ) ||
      activeFrame?.jugadores.find(
        (p) => p.equipo === team && p.dorsal === dorsal && p.rolEntidad !== 'staff'
      );
    if (!refPlayer) return;

    const bounds = resolveTeamXBounds(team);
    const deltaY = laneSpec.yCenter - refPlayer.y;
    let deltaX = 0;
    if (zoneX) {
      const canonicalX = zoneX === 'defensa' ? 22 : zoneX === 'medio' ? 38 : 47;
      const targetX = attackingLeft ? 100 - canonicalX : canonicalX;
      deltaX = targetX - refPlayer.x;
    }

    for (const fg of nextFrames) {
      for (const p of fg.jugadores) {
        if (p.id === refPlayer.id || (p.equipo === team && p.dorsal === dorsal)) {
          p.y = clampNormY(p.y + deltaY);
          if (zoneX) {
            p.x = clampNormX(
              Math.max(bounds.minX, Math.min(bounds.maxX, p.x + deltaX))
            );
          }
        }
      }
    }
  };

  const now = Date.now();
  const defaultEquipColors: Record<Exclude<EquipmentType, 'pelota'>, string> = {
    cono: '#f97316',
    plato: '#facc15',
    valla: '#38bdf8',
    escalera: '#facc15',
    arco: '#ffffff',
    estaca: '#facc15',
  };

  ops.forEach((op, opIdx) => {
    if (op.kind === 'change_dorsal') {
      for (const fg of nextFrames) {
        const fromPlayers = fg.jugadores.filter(
          (p) => p.equipo === op.team && p.dorsal === op.fromDorsal
        );
        const toPlayers = fg.jugadores.filter(
          (p) => p.equipo === op.team && p.dorsal === op.toDorsal
        );
        for (const fp of fromPlayers) {
          fp.dorsal = op.toDorsal;
          fp.nombre = sanitizeAiPlayerName(fp.nombre, op.team, op.toDorsal);
        }
        for (const tp of toPlayers) {
          tp.dorsal = op.fromDorsal;
          tp.nombre = sanitizeAiPlayerName(tp.nombre, op.team, op.fromDorsal);
        }
      }
      return;
    }

    if (op.kind === 'move_player_to_lane') {
      shiftPlayerToLane(op.team, op.dorsal, op.laneNumber, op.zoneX);
      return;
    }

    if (op.kind === 'set_wingers_mode') {
      shiftPlayerToLane(op.team, 7, op.mode === 'interno' ? 2 : 1);
      shiftPlayerToLane(op.team, 11, op.mode === 'interno' ? 4 : 5);
      const attackingLeft = resolveIncrementalTeamAttackingLeft(op.team, {
        ...baseState,
        frames: nextFrames,
      });
      resolveTeamCollisionsOnFrames(
        nextFrames,
        op.team,
        attackingLeft,
        resolveTeamXBounds(op.team),
        { ...intent, wingerMode: op.mode }
      );
      return;
    }

    if (op.kind === 'set_fullbacks_mode') {
      const attackingLeft = resolveIncrementalTeamAttackingLeft(op.team, {
        ...baseState,
        frames: nextFrames,
      });
      if (op.mode === 'externo') {
        shiftPlayerToLane(op.team, 4, 1);
        shiftPlayerToLane(op.team, 3, 5);
        return;
      }

      const bounds = resolveTeamXBounds(op.team);
      const attackDir = attackingLeft ? -1 : 1;
      const frame0Team =
        nextFrames[0]?.jugadores.filter(
          (p) => p.equipo === op.team && p.rolEntidad !== 'staff'
        ) || [];
      const findRef = (dorsal: number) =>
        frame0Team.find((p) => p.dorsal === dorsal);
      const p2 = findRef(2);
      const p6 = findRef(6);
      const p4 = findRef(4);
      const p3 = findRef(3);
      const p5 = findRef(5);
      const p8 = findRef(8);

      const cbAvgX =
        p2 && p6
          ? (p2.x + p6.x) / 2
          : p2
            ? p2.x
            : p6
              ? p6.x
              : bounds.minX;

      // #5 y #8 mantienen dominio estricto del carril central (Carril 3)
      if (p5 && p8) {
        if (intent.structure === '4-3-3') {
          shiftPlayerToLane(op.team, 5, 3);
          const p5Ref = findRef(5);
          const p8Ref = findRef(8);
          if (p8Ref) {
            const targetY8 = 50;
            const minX8 = (p5Ref?.x ?? cbAvgX) + attackDir * 7.5;
            const dx8 =
              p5Ref && Math.abs(p8Ref.x - p5Ref.x) < 6.5
                ? Math.max(bounds.minX, Math.min(bounds.maxX, minX8)) - p8Ref.x
                : 0;
            const dy8 = targetY8 - p8Ref.y;
            for (const fg of nextFrames) {
              const fp8 = fg.jugadores.find((p) => p.id === p8Ref.id);
              if (fp8) {
                fp8.x = clampNormX(
                  Math.max(bounds.minX, Math.min(bounds.maxX, fp8.x + dx8))
                );
                fp8.y = clampNormY(fp8.y + dy8);
              }
            }
          }
        } else {
          const targetY5 = attackingLeft ? 43.5 : 56.5;
          const targetY8 = attackingLeft ? 56.5 : 43.5;
          const needCentering5 = p5.y < 41 || p5.y > 59 || Math.abs(p5.y - p8.y) < 10;
          const needCentering8 = p8.y < 41 || p8.y > 59 || Math.abs(p5.y - p8.y) < 10;
          if (needCentering5 || needCentering8) {
            for (const fg of nextFrames) {
              const fp5 = fg.jugadores.find((p) => p.id === p5.id);
              const fp8 = fg.jugadores.find((p) => p.id === p8.id);
              if (fp5 && needCentering5) fp5.y = clampNormY(targetY5);
              if (fp8 && needCentering8) fp8.y = clampNormY(targetY8);
            }
          }
        }
      } else if (p5 && (p5.y < 41 || p5.y > 59)) {
        shiftPlayerToLane(op.team, 5, 3);
      }

      // Laterales #4 y #3 se adelantan y cierran hacia half-spaces (Carriles 2 y 4)
      const moveFullback = (
        fb: PitchPlayer | undefined,
        targetLane: TacticalLaneNumber
      ) => {
        if (!fb) return;
        const targetY = getTacticalLaneSpec(targetLane, attackingLeft).yCenter;
        const minAdvancedX = cbAvgX + attackDir * 7.5;
        const needsAdvanceX = (fb.x - cbAvgX) * attackDir < 6.5;
        const targetX = needsAdvanceX
          ? Math.max(bounds.minX, Math.min(bounds.maxX, minAdvancedX))
          : fb.x;
        const deltaX = targetX - fb.x;
        const deltaY = targetY - fb.y;
        for (const fg of nextFrames) {
          const fp = fg.jugadores.find(
            (p) => p.id === fb.id || (p.equipo === op.team && p.dorsal === fb.dorsal)
          );
          if (fp) {
            fp.x = clampNormX(
              Math.max(bounds.minX, Math.min(bounds.maxX, fp.x + deltaX))
            );
            fp.y = clampNormY(fp.y + deltaY);
          }
        }
      };

      moveFullback(p4, 2);
      moveFullback(p3, 4);

      resolveTeamCollisionsOnFrames(nextFrames, op.team, attackingLeft, bounds, {
        ...intent,
        fullbackMode: 'interno',
      });
      return;
    }

    if (op.kind === 'apply_midfield_structure') {
      const attackingLeft = resolveIncrementalTeamAttackingLeft(op.team, {
        ...baseState,
        frames: nextFrames,
      });
      const bounds = resolveTeamXBounds(op.team);
      if (op.structure === '4-3-3') {
        shiftPlayerToLane(op.team, 5, 3);
        shiftPlayerToLane(op.team, 8, intent.fullbackMode === 'interno' ? 3 : 2);
        shiftPlayerToLane(op.team, 10, 4);
      } else if (
        op.structure === '4-2-3-1' ||
        op.structure === '4-4-2' ||
        op.structure === '3-4-3' ||
        op.structure === '4-2-2-2' ||
        op.structure === '3-4-2-1'
      ) {
        alignDoublePivotParallelOnFrames(nextFrames, op.team, attackingLeft, bounds);
        if (op.structure === '3-4-3') {
          shiftPlayerToLane(op.team, 7, 2);
          shiftPlayerToLane(op.team, 11, 4);
        }
      }
      resolveTeamCollisionsOnFrames(nextFrames, op.team, attackingLeft, bounds, intent);
      return;
    }

    if (op.kind === 'add_equipment') {
      const attackingLeft = resolveIncrementalTeamAttackingLeft('A', {
        ...baseState,
        frames: nextFrames,
      });
      const targetY =
        op.laneNumber !== undefined
          ? getTacticalLaneSpec(op.laneNumber, attackingLeft).yCenter
          : 50;

      if (op.eqType === 'pelota') {
        const activeIdx = Math.min(
          Math.max(0, baseState.activeFrameIndex),
          nextFrames.length - 1
        );
        for (let i = 0; i < op.count; i++) {
          const offsetX = op.count === 1 ? 0 : (i - (op.count - 1) / 2) * 5;
          nextFrames[activeIdx]?.pelotas.push({
            id: `voice-inc-ball-${now}-${opIdx}-${i}`,
            x: clampNormX(50 + offsetX),
            y: clampNormY(targetY),
          });
        }
      } else {
        for (let i = 0; i < op.count; i++) {
          const offsetX = op.count === 1 ? 0 : (i - (op.count - 1) / 2) * 7;
          nextEquipment.push({
            id: `voice-inc-eq-${now}-${opIdx}-${i}`,
            tipo: op.eqType,
            x: clampNormX(50 + offsetX),
            y: clampNormY(targetY),
            color: defaultEquipColors[op.eqType] || '#f97316',
            rotation: 0,
            scale: 1,
          });
        }
      }
      return;
    }

    if (op.kind === 'remove_equipment') {
      if (op.eqType === 'pelota') {
        for (const fg of nextFrames) {
          fg.pelotas = [];
        }
      } else {
        for (let i = nextEquipment.length - 1; i >= 0; i--) {
          if (nextEquipment[i].tipo === op.eqType) {
            nextEquipment.splice(i, 1);
          }
        }
      }
    }
  });

  return sanitizeBoardState({
    ...baseState,
    equipment: nextEquipment,
    frames: nextFrames,
  });
}

/**
 * Directly maps parsed voice tokens onto a deterministic BoardState without manual placement.
 * When `isIncrementalEdit` is true and the canvas already has frames, applies targeted incremental
 * operations while keeping untouched entities, coordinates, and pass sequences intact.
 */
export function synthesizeBoardFromVoiceTokens(
  parsed: ParsedVoiceTactics,
  baseState: BoardState
): BoardState {
  if (parsed.isIncrementalEdit && baseState.frames.length > 0) {
    const intent = detectTacticalIntentFromPrompt(parsed.rawTranscript);
    return applyIncrementalOperationsToBoard(parsed.incrementalOps, baseState, intent);
  }

  const jugadores: PitchPlayer[] = [];

  // Place Team A in balanced vertical columns respecting active orientation
  const placeTeam = (count: number, equipo: 'A' | 'B') => {
    const cols = count <= 4 ? 2 : 3;
    const isFlipped = Boolean(baseState.isPitchFlipped);
    for (let i = 0; i < count; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const rowsInCol = Math.ceil((count - col) / cols);
      const rawX =
        equipo === 'A'
          ? 22 + col * 13
          : 78 - col * 13;
      const rawY =
        rowsInCol <= 1 ? 50 : 20 + (row * 60) / Math.max(1, rowsInCol - 1);
      const x = clampNormX(isFlipped ? 100 - rawX : rawX);
      const y = clampNormY(isFlipped ? 100 - rawY : rawY);
      const dorsal = i + 1;
      jugadores.push({
        id: `voice-${equipo}${dorsal}`,
        dorsal,
        nombre: sanitizeAiPlayerName('', equipo, dorsal),
        equipo,
        x,
        y,
      });
    }
  };

  placeTeam(parsed.teamACount, 'A');
  placeTeam(parsed.teamBCount, 'B');

  // Place jokers along central spine
  for (let j = 0; j < parsed.jokerCount; j++) {
    jugadores.push({
      id: `voice-J${j + 1}`,
      dorsal: 90 + j + 1,
      nombre: `Comodín ${j + 1}`,
      equipo: 'A',
      x: 50,
      y: clampNormY(parsed.jokerCount === 1 ? 50 : 25 + (j * 50) / (parsed.jokerCount - 1)),
    });
  }

  // Place requested equipment deterministically
  const equipment: PitchEquipment[] = [];
  const now = Date.now();
  if (parsed.materiales.includes('plato') || parsed.materiales.includes('cono')) {
    const kind = parsed.materiales.includes('cono') ? 'cono' : 'plato';
    const corners: Array<[number, number]> = [
      [18, 16],
      [82, 16],
      [18, 84],
      [82, 84],
    ];
    corners.forEach(([x, y], idx) => {
      equipment.push({
        id: `voice-eq-${now}-${idx}`,
        tipo: kind,
        x,
        y,
        color: kind === 'cono' ? '#f97316' : '#facc15',
        rotation: 0,
        scale: 1,
      });
    });
  }

  if (parsed.materiales.includes('arco')) {
    equipment.push(
      {
        id: `voice-arco-1-${now}`,
        tipo: 'arco',
        x: 12,
        y: 50,
        color: '#ffffff',
        rotation: 90,
        scale: 1,
      },
      {
        id: `voice-arco-2-${now}`,
        tipo: 'arco',
        x: 88,
        y: 50,
        color: '#ffffff',
        rotation: 270,
        scale: 1,
      }
    );
  }

  if (parsed.materiales.includes('valla')) {
    equipment.push({
      id: `voice-valla-${now}`,
      tipo: 'valla',
      x: 50,
      y: 14,
      color: '#38bdf8',
      rotation: 0,
      scale: 1,
    });
  }

  if (parsed.materiales.includes('escalera')) {
    equipment.push({
      id: `voice-esc-${now}`,
      tipo: 'escalera',
      x: 50,
      y: 88,
      color: '#facc15',
      rotation: 0,
      scale: 1,
    });
  }

  // Add delimited zone for reduced space / rondo
  const zonas: PitchZone[] = [];
  if (parsed.pitchMode === 'liso' || /reducido|rondo/i.test(parsed.espacioLabel + parsed.objetivoTactico)) {
    zonas.push({
      id: `voice-zn-${now}`,
      forma: /rondo/i.test(parsed.objetivoTactico) ? 'ellipse' : 'rect',
      x: 20,
      y: 18,
      width: 60,
      height: 64,
      color: '#4ade80',
    });
  }

  const frame: AnimationFrame = {
    id: `voice-frame-${now}`,
    paso: 1,
    jugadores,
    pelotas: [{ id: `voice-ball-${now}`, x: 35, y: 50 }],
    flechas: [],
    zonas,
  };

  return sanitizeBoardState({
    ...baseState,
    pitchMode: parsed.pitchMode,
    showThirdsZones: parsed.dividirEnTercios ?? baseState.showThirdsZones,
    equipment,
    frames: [frame],
    activeFrameIndex: 0,
  });
}
