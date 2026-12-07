import {
  AnimationFrame,
  BoardState,
  EquipmentType,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchZone,
} from '../types/tactical';
import { clampNormX, clampNormY } from '../utils/coordinates';
import { sanitizeBoardState } from '../engine/polygonValidation';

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
  };
}

/**
 * Directly maps parsed voice tokens onto a deterministic BoardState without manual placement.
 */
export function synthesizeBoardFromVoiceTokens(
  parsed: ParsedVoiceTactics,
  baseState: BoardState
): BoardState {
  const jugadores: PitchPlayer[] = [];

  // Place Team A in balanced vertical columns on left/center-left
  const placeTeam = (count: number, equipo: 'A' | 'B') => {
    const cols = count <= 4 ? 2 : 3;
    for (let i = 0; i < count; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const rowsInCol = Math.ceil((count - col) / cols);
      const x =
        equipo === 'A'
          ? clampNormX(22 + col * 13)
          : clampNormX(78 - col * 13);
      const y = clampNormY(
        rowsInCol <= 1 ? 50 : 20 + (row * 60) / Math.max(1, rowsInCol - 1)
      );
      jugadores.push({
        id: `voice-${equipo}${i + 1}`,
        dorsal: i + 1,
        nombre: `${equipo === 'A' ? 'J' : 'R'}${i + 1}`,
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
