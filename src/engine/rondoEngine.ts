import {
  AnimationFrame,
  MULTI_TEAM_PALETTE,
  PitchArrow,
  PitchBall,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchTeamId,
  PitchTextAnnotation,
  PitchZone,
} from '../types/tactical';
import { getBasePitchMode, getCorridorOrientation } from '../utils/pitchOverlays';
import {
  computeCleanExteriorAmplitudeSlots,
  computeExteriorEdgeMidpointSlots,
  computeInwardGoalRotation,
  computeParallelExteriorSlide,
  enforceExteriorClearanceFromConesAndGoals,
  evaluatePassLineAgainstDefenders,
  findNearestPolygonEdge,
  getPolygonEdges,
  isPointInPolygon,
  projectPointStrictlyInsidePolygon,
  promptExplicitlyAddsExtraJokers,
  requiresFinishingShot,
  resolveInteriorPolygonPositions,
  sanitizeAiPlayerName,
} from './tacticalValidationLayer';
import {
  MIN_PLAYER_SEPARATION,
  resolveFramePlayerCollisions,
} from './anchoredScenarioMemory';

/* -------------------------------------------------------------------------- */
/* Rondo, perimeter possession & multizone reduced-space engine               */
/* - Exact per-team counts (no extra #7..#12 filler dorsals).                 */
/* - Cones strictly at polygon vertices.                                      */
/* - Classic rondos / explicit "por fuera": outer players equidistant on      */
/*   sides between vertices (only on cones if explicitly requested).          */
/* - Zone reduced-space drills without exterior supports: all players strictly*/
/*   inside their rectangle (>= 7% margin from dashed borders & cones).       */
/* - Neutral orange jokers (#F97316) inside ("por dentro") or outside ("por   */
/*   fuera"), plus colored/interleaved exterior supports (e.g. Azul/Rojo).    */
/* - Ball and pass arrows anchored to real holder coordinates on every frame. */
/* -------------------------------------------------------------------------- */

export type RondoShape =
  | 'square'
  | 'rectangle'
  | 'diamond'
  | 'triangle'
  | 'pentagon'
  | 'hexagon'
  | 'circle';

export type RondoLayoutMode =
  | 'standard'
  | 'interior_vs_with_exterior'
  | 'three_rectangles_corridor'
  | 'four_team_reduced'
  | 'grid_quadrants'
  | 'horizontal_zones';

export interface GridQuadrantsSpec {
  rows: number;
  cols: number;
  oppositeDiagonal: boolean;
  perQuadrantPairs: boolean;
  perCellVs: boolean;
  centerJoker: boolean;
  exteriorSupportsCount: number;
  hasExplicitNumericVs: boolean;
}

export interface HorizontalZonesSpec {
  zoneCount: number;
  withCenterVerticalLine: boolean;
  withGoalkeepers: boolean;
}

export interface ColorSplitSpec {
  team: 'A' | 'B' | 'C' | 'D';
  total: number;
  pressing: number;
  corridor: number;
  other: number;
}

export interface ThreeRectGroupEntry {
  team: 'A' | 'B' | 'C' | 'D';
  count: number;
}

export interface ThreeRectanglesExplicitSpec {
  leftGroups: ThreeRectGroupEntry[];
  corridorGroups: ThreeRectGroupEntry[];
  rightGroups: ThreeRectGroupEntry[];
  initialBallTeam: 'A' | 'B' | 'C' | 'D' | null;
  withTwoEndGoals: boolean;
}

export interface RondoSpec {
  layoutMode: RondoLayoutMode;
  modules: number; // 1..6 simultaneous circuits
  shape: RondoShape;
  outer: number; // possession players on the perimeter (classic rondo)
  inner: number; // pressing players inside (classic rondo)
  jokers: number; // outside neutral jokers (classic rondo / multizone)
  insideJokers: number; // neutral orange jokers placed in the interior center ("+ 1 por dentro")
  interiorTeams: Array<{ team: 'A' | 'B' | 'C' | 'D'; count: number }>; // for interior_vs_with_exterior
  exteriorColoredSequence: Array<'A' | 'B' | 'C' | 'D'>; // e.g. ['A','B','A','B','A','B'] intercalados
  hasExplicitExterior: boolean; // explicit "afuera" / "por fuera" / "apoyos exteriores"
  onVertices: boolean; // explicit exception: "en los conos" / "en los vértices"
  teamOrder: Array<'A' | 'B' | 'C' | 'D'>; // 2..4 active teams
  playersPerTeam: number | null; // e.g. "3 equipos de 6 jugadores"
  colorSplits: Partial<Record<'A' | 'B' | 'C' | 'D', ColorSplitSpec>>;
  swapRule: boolean; // "el que toca sale y el de afuera entra"
  pressureRotation: boolean; // pressers change quadrant / rotate roles
  finalization: boolean;
  pitchHint: 'f11' | 'f9' | null;
  explicitPitchRequested: boolean; // true only if user explicitly asked for f11/f9/media cancha/cancha completa
  noJokersExplicit?: boolean;
  jokerColor?: string;
  withGoalkeepers?: boolean;
  goalkeepersIncluded?: boolean;
  allInsideBox?: boolean;
  jokerSides?: Array<'top' | 'bottom' | 'left' | 'right'>;
  jokerAmplitude?: boolean;
  jokersOnEdgeMidpoints?: boolean;
  explicitVsCount?: boolean;
  explicitShape?: boolean;
  explicitVertexRule?: boolean;
  explicitlyAddsJokers?: boolean;
  explicitJokerPlacement?: 'inside' | 'outside' | 'both';
  threeRectSpec?: ThreeRectanglesExplicitSpec;
  gridSpec?: GridQuadrantsSpec;
  horizontalZonesSpec?: HorizontalZonesSpec;
}

export interface RondoSurface {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface RondoBuildOptions {
  pitchMode: PitchMode;
  surface: RondoSurface;
  goalX: number | null;
}

export interface RondoBuildResult {
  frames: AnimationFrame[];
  equipment: PitchEquipment[];
  summary: string;
}

interface Vec {
  x: number;
  y: number;
}

const MAX_RONDO_MODULES = 6;

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  un: 1,
  una: 1,
  uno: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
};

const COLOR_WORD_TO_TEAM: ReadonlyArray<{
  team: 'A' | 'B' | 'C' | 'D';
  regex: RegExp;
}> = [
  { team: 'A', regex: /\bazul(?:es)?\b/i },
  { team: 'B', regex: /\broj[oa]s?\b/i },
  { team: 'C', regex: /\bamarill[oa]s?\b/i },
  { team: 'D', regex: /\b(?:violetas?|morad[oa]s?|lilas?|purpuras?)\b/i },
];

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function clampNum(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function wordToNumber(token: string): number {
  const asWord = NUMBER_WORDS[token];
  if (asWord !== undefined) return asWord;
  const parsed = parseInt(token, 10);
  return Number.isFinite(parsed) ? parsed : 1;
}

function colorTokenToTeam(token: string): 'A' | 'B' | 'C' | 'D' | null {
  const entry = COLOR_WORD_TO_TEAM.find((e) => e.regex.test(token));
  return entry ? entry.team : null;
}

function formatTeamPlayerName(equipo: PitchTeamId, dorsal: number): string {
  if (equipo === 'A' || equipo === 'B') {
    return sanitizeAiPlayerName(undefined, equipo, dorsal);
  }
  if (equipo === 'neutral') {
    return `Comodín ${dorsal}`;
  }
  return `Equipo ${equipo} ${dorsal}`;
}

function extractColorSplits(
  normalizedText: string
): Partial<Record<'A' | 'B' | 'C' | 'D', ColorSplitSpec>> {
  const splits: Partial<Record<'A' | 'B' | 'C' | 'D', ColorSplitSpec>> = {};
  const subgroupRegex =
    /\b(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|\d{1,2})\s+(?:jugadores?\s+)?(azul(?:es)?|roj[oa]s?|amarill[oa]s?|violetas?|morad[oa]s?|lilas?|purpuras?)\b/g;

  let match: RegExpExecArray | null;
  while ((match = subgroupRegex.exec(normalizedText)) !== null) {
    const count = clampInt(wordToNumber(match[1]), 1, 11);
    const team = colorTokenToTeam(match[2]);
    if (!team) continue;

    // Inspect only the local clause after this color match without consuming subsequent color matches
    const rest = normalizedText.slice(match.index + match[0].length);
    const clause = rest.split(/[,.;\n]/)[0] || '';
    const localTail =
      clause.split(
        /\by\s+(?:un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|\d{1,2})\b/
      )[0] || '';

    const current = splits[team] ?? {
      team,
      total: 0,
      pressing: 0,
      corridor: 0,
      other: 0,
    };

    const isCorridor = /\b(?:pasillo|carril\s*central|zona\s*central|medio|intercept)\b/.test(
      localTail
    );
    const isPressing = /\b(?:presion|presiona|recuper|defiend|marca|adentro|interior)\b/.test(
      localTail
    );

    current.total += count;
    if (isCorridor) {
      current.corridor += count;
    } else if (isPressing) {
      current.pressing += count;
    } else {
      current.other += count;
    }
    splits[team] = current;
  }

  return splits;
}

function detectTeamOrder(
  normalizedText: string,
  explicitTeamCount: number | null,
  allowSingleTeam = false
): Array<'A' | 'B' | 'C' | 'D'> {
  const found: Array<{ team: 'A' | 'B' | 'C' | 'D'; index: number }> = [];
  for (const entry of COLOR_WORD_TO_TEAM) {
    const m = entry.regex.exec(normalizedText);
    if (m) {
      found.push({ team: entry.team, index: m.index });
    }
  }
  found.sort((a, b) => a.index - b.index);
  const ordered: Array<'A' | 'B' | 'C' | 'D'> = found.map((f) => f.team);

  if (allowSingleTeam && explicitTeamCount === null && ordered.length >= 1) {
    return ordered.slice(0, 4);
  }

  const defaults: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
  const minTeams = allowSingleTeam ? 1 : 2;
  const desiredCount = Math.max(
    minTeams,
    Math.min(4, explicitTeamCount ?? Math.max(minTeams, ordered.length))
  );
  for (const fallbackTeam of defaults) {
    if (ordered.length >= desiredCount) break;
    if (!ordered.includes(fallbackTeam)) {
      ordered.push(fallbackTeam);
    }
  }
  return ordered.slice(0, 4);
}

function buildExteriorColoredSequence(
  counts: Array<{ team: 'A' | 'B' | 'C' | 'D'; count: number }>,
  interleaved: boolean
): Array<'A' | 'B' | 'C' | 'D'> {
  if (counts.length === 0) return [];
  if (!interleaved) {
    const seq: Array<'A' | 'B' | 'C' | 'D'> = [];
    for (const item of counts) {
      for (let i = 0; i < item.count; i++) seq.push(item.team);
    }
    return seq;
  }
  // Prefer starting with Azul ('A') when alternating Azul & Rojo
  const queues = counts
    .slice()
    .sort((a, b) => (a.team === 'A' ? -1 : b.team === 'A' ? 1 : 0))
    .map((item) => ({ team: item.team, remaining: item.count }));
  const seq: Array<'A' | 'B' | 'C' | 'D'> = [];
  let added = true;
  while (added) {
    added = false;
    for (const q of queues) {
      if (q.remaining > 0) {
        seq.push(q.team);
        q.remaining -= 1;
        added = true;
      }
    }
  }
  return seq;
}

function parseThreeRectanglesExplicitSpec(raw: string): ThreeRectanglesExplicitSpec {
  const leftGroups: ThreeRectGroupEntry[] = [];
  const corridorGroups: ThreeRectGroupEntry[] = [];
  const rightGroups: ThreeRectGroupEntry[] = [];

  const leftRe = /\b(?:zona\s+izquierda|rectangulo\s+izquierdo|cuadro\s+izquierdo|lado\s+izquierdo|a\s+la\s+izquierda|en\s+la\s+izquierda|izquierda)\b/;
  const rightRe = /\b(?:zona\s+derecha|rectangulo\s+derecho|cuadro\s+derecho|lado\s+derecho|a\s+la\s+derecha|en\s+la\s+derecha|derecha)\b/;
  const corridorRe = /\b(?:pasillo\s+(?:vertical\s+)?central|pasillo\s+del?\s+medio|zona\s+central|rectangulo\s+central|en\s+el\s+pasillo|en\s+el\s+centro|intercept\w*)\b/;

  const pushGroup = (target: ThreeRectGroupEntry[], team: 'A' | 'B' | 'C' | 'D', count: number) => {
    const existing = target.find((g) => g.team === team);
    if (existing) {
      existing.count = clampInt(existing.count + count, 1, 11);
    } else {
      target.push({ team, count: clampInt(count, 1, 11) });
    }
  };

  // Split into clauses while keeping each zone + its color subgroups coherent
  const clauses = raw
    .split(/[,.;\n]+|\by\s+(?=(?:en\s+)?(?:zona\s+|rectangulo\s+|pasillo\s+|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|\d{1,2}\s+(?:jugadores?\s+)?(?:azul|roj|amarill|violet)))/)
    .map((c) => c.trim())
    .filter(Boolean);

  const colorCountRe =
    /\b(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|\d{1,2})\s+(?:jugadores?\s+)?(azul(?:es)?|roj[oa]s?|amarill[oa]s?|violetas?|morad[oa]s?|lilas?|purpuras?)\b/g;

  for (const clause of clauses) {
    const hasLeft = leftRe.test(clause);
    const hasRight = rightRe.test(clause);
    const hasCorridor = corridorRe.test(clause);
    if (!hasLeft && !hasRight && !hasCorridor) continue;

    // Pick the zone target for this clause (if multiple zones appear in one clause, resolve per-match locality)
    let m: RegExpExecArray | null;
    colorCountRe.lastIndex = 0;
    while ((m = colorCountRe.exec(clause)) !== null) {
      const count = clampInt(wordToNumber(m[1]), 1, 11);
      const team = colorTokenToTeam(m[2]);
      if (!team) continue;

      let zone: 'left' | 'corridor' | 'right' = hasCorridor && !hasLeft && !hasRight
        ? 'corridor'
        : hasRight && !hasLeft
          ? 'right'
          : hasLeft && !hasRight
            ? 'left'
            : 'corridor';

      // Disambiguate if clause mentions more than one zone by checking the tail after the match first
      if ((hasLeft ? 1 : 0) + (hasRight ? 1 : 0) + (hasCorridor ? 1 : 0) > 1) {
        const after = clause.slice(m.index + m[0].length);
        const before = clause.slice(0, m.index);
        if (corridorRe.test(after)) zone = 'corridor';
        else if (rightRe.test(after)) zone = 'right';
        else if (leftRe.test(after)) zone = 'left';
        else if (corridorRe.test(before)) zone = 'corridor';
        else if (rightRe.test(before)) zone = 'right';
        else if (leftRe.test(before)) zone = 'left';
      }

      if (zone === 'left') pushGroup(leftGroups, team, count);
      else if (zone === 'right') pushGroup(rightGroups, team, count);
      else pushGroup(corridorGroups, team, count);
    }
  }

  // Detect which team/color initiates the ball in Paso 1
  let initialBallTeam: 'A' | 'B' | 'C' | 'D' | null = null;
  const initPatterns: RegExp[] = [
    /\b(azul(?:es)?|roj[oa]s?|amarill[oa]s?|violetas?)\s+(?:pasa(?:n)?|inicia(?:n)?|empieza(?:n)?|arranca(?:n)?|comienza(?:n)?|tiene(?:n)?\s+(?:el\s+)?balon|con\s+(?:el\s+)?balon|sale(?:n)?\s+jugando)\b/,
    /\b(?:inicia(?:n)?|empieza(?:n)?|arranca(?:n)?|comienza(?:n)?|salen?|posesion\s+(?:inicial\s+)?de|balon\s+(?:para|en|de))\s+(?:los?\s+|el\s+equipo\s+)?(azul(?:es)?|roj[oa]s?|amarill[oa]s?|violetas?)\b/,
  ];
  for (const re of initPatterns) {
    const im = raw.match(re);
    if (im && im[1]) {
      const t = colorTokenToTeam(im[1]);
      if (t) {
        initialBallTeam = t;
        break;
      }
    }
  }

  const withTwoEndGoals =
    /\b(?:(?:2|dos)\s+(?:mini[\s-]?)?(?:arcos?|porterias?)(?:\s+moviles?)?|arcos?\s+moviles?\s+en\s+(?:los\s+)?extremos?|con\s+arcos?\s+moviles?)\b/.test(
      raw
    );

  return {
    leftGroups,
    corridorGroups,
    rightGroups,
    initialBallTeam,
    withTwoEndGoals,
  };
}

/**
 * Detects a rondo, perimeter possession, interior-vs-exterior drill, 3-rectangle multizone,
 * or multi-team (2-4 teams) reduced-space request. Returns null for 11v11 / 9v9 formations.
 */
export function parseRondoRequest(prompt?: string): RondoSpec | null {
  const normalizedPrompt = (prompt || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Defense-in-depth: if upstream accidentally concatenated the same prompt twice ("X X"), deduplicate it
  let raw = normalizedPrompt;
  if (raw.length >= 16) {
    const mid = Math.floor(raw.length / 2);
    if (raw[mid] === ' ' && raw.slice(0, mid) === raw.slice(mid + 1)) {
      raw = raw.slice(0, mid);
    }
  }

  // Never intercept standard 11v11 / 9v9 formation matchups
  if (
    !(/\brondos?\b/.test(raw)) &&
    /(?<!\d)(?:1\s*-\s*)?(?:4\s*-\s*3\s*-\s*3|4\s*-\s*2\s*-\s*3\s*-\s*1|4\s*-\s*4\s*-\s*2|3\s*-\s*5\s*-\s*2|3\s*-\s*4\s*-\s*3|3\s*-\s*3\s*-\s*2|3\s*-\s*4\s*-\s*1|2\s*-\s*4\s*-\s*2|3\s*-\s*2\s*-\s*3)(?!\d)/.test(
      raw
    )
  ) {
    return null;
  }

  const hasRondoWord = /\brondos?\b/.test(raw);
  const hasThreeRects =
    /\b(?:3|tres)\s+rectangulos?\b/.test(raw) ||
    /\bpasillo\s+vertical\s+central\b/.test(raw);
  const teamCountMatch = raw.match(/\b(dos|tres|cuatro|[2-4])\s+equipos\b/);
  const explicitTeamCount = teamCountMatch ? clampInt(wordToNumber(teamCountMatch[1]), 2, 4) : null;
  const hasReducedContext =
    /\b(?:reducido|posesion|rondo|rectangul|cuadrad|hexagon|pentagon|triangul|rombo|diamante|circul|redond|pasillo|comodin|multizona)\b/.test(
      raw
    );
  const colorSplits = extractColorSplits(raw);
  const hasExplicitColorCounts = Object.keys(colorSplits).length > 0;
  const hasReducedWithColorCounts = hasExplicitColorCounts && hasReducedContext;

  const hasMultiTeamReduced =
    (explicitTeamCount !== null && explicitTeamCount >= 3 && hasReducedContext) ||
    hasReducedWithColorCounts;

  const hasExplicitExterior =
    /\b(?:por\s+fuera|afuera|fuera\s+del?\s+(?:rondo|espacio|cuadrado|cuadro|rectangulo|triangulo|rombo|circulo|poligono|zona)|apoyos?\s+exteriores?|comodines?\s+exteriores?|en\s+el\s+perimetro)\b/.test(
      raw
    );

  // Detect interior NvN + exterior supports/comodines (e.g. "4vs4 por dentro y 4 comodines por fuera"
  // or "3 rojos vs 3 azules por dentro y 6 comodines por fuera, 3 rojos y 3 azules intercalados")
  const interiorColoredVsMatch = raw.match(
    /\b(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|\d{1,2})\s+(azul(?:es)?|roj[oa]s?|amarill[oa]s?|violetas?)\s*(?:v|vs\.?|contra)\s*(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|\d{1,2})\s+(azul(?:es)?|roj[oa]s?|amarill[oa]s?|violetas?)\s*(?:por\s+dentro|adentro|en\s+el\s+interior)\b/
  );
  const interiorNumericVsMatch = raw.match(
    /(?<!\d)(\d{1,2})\s*(?:v|vs\.?|contra)\s*(\d{1,2})(?!\d)\s*(?:por\s+dentro|adentro|en\s+el\s+interior)\b/
  );
  const hasInteriorVsWithExterior =
    Boolean(interiorColoredVsMatch || interiorNumericVsMatch) && hasExplicitExterior;

  // Detect explicit "4 afuera y 2 adentro" style counts (supports N >= 1)
  const explicitOutMatch = raw.match(
    /\b(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|\d{1,2})\s+(?:jugadores?\s+)?(?:por\s+fuera|afuera)\b/
  );
  const explicitInMatch = raw.match(
    /\b(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|\d{1,2})\s+(?:jugadores?\s+)?(?:por\s+dentro|adentro)\b/
  );
  const hasExplicitInsideOutside = Boolean(explicitOutMatch && explicitInMatch);

  // Exclusive triggers for Matrix Grids (N x M) and Horizontal Zones (never intercept classic rondos / 3-rects)
  const hasHorizontalZonesTrigger = /\b(?:zonas?\s+horizontales?|franjas?\s+horizontales?)\b/.test(
    raw
  );
  const matrixDimMatch =
    raw.match(/(?<!\d)([1-6])\s*[x×]\s*([1-6])(?!\d)/) ||
    raw.match(/\b(?:grilla|cuadricula|matriz|emparrillado)\s+(?:de\s+)?([1-6])\s+por\s+([1-6])\b/);
  const quadrantCountMatch = raw.match(
    /\b(4|6|8|9|12|cuatro|seis|ocho|nueve|doce)\s+(?:cuadrantes?|zonas?|celdas?|cuadros?)\b/
  );
  const hasGridPhrase =
    /\b(?:cuadrado\s+dividido\s+en\s+(?:4|cuatro)|grilla\s+de|emparrillado|cuadricula)\b/.test(raw);
  const hasValidMatrixDim =
    matrixDimMatch !== null &&
    parseInt(matrixDimMatch[1], 10) * parseInt(matrixDimMatch[2], 10) >= 4;
  const hasGridTrigger =
    !hasThreeRects &&
    !hasHorizontalZonesTrigger &&
    (hasValidMatrixDim || quadrantCountMatch !== null || hasGridPhrase);

  const hasReducedVsDrill =
    hasReducedContext &&
    /(?<!\d)\d{1,2}\s*(?:v|vs\.?|contra)\s*\d{1,2}(?!\d)/.test(raw) &&
    !/(?<!\d)(?:9\s*(?:v|vs\.?)\s*9|11\s*(?:v|vs\.?)\s*11)(?!\d)/.test(raw);

  if (
    !hasRondoWord &&
    !hasThreeRects &&
    !hasMultiTeamReduced &&
    !hasInteriorVsWithExterior &&
    !hasExplicitInsideOutside &&
    !hasGridTrigger &&
    !hasHorizontalZonesTrigger &&
    !hasReducedVsDrill
  ) {
    return null;
  }

  const teamOrder = detectTeamOrder(raw, explicitTeamCount, hasExplicitColorCounts);

  const countRegexSource = '(?<!\\d)(\\d{1,2})\\s*(?:v|vs\\.?|contra)\\s*(\\d{1,2})(?!\\d)';
  const countMatch = raw.match(new RegExp(countRegexSource));
  let outer = clampInt(countMatch ? parseInt(countMatch[1], 10) : 4, 1, 11);
  let inner = clampInt(countMatch ? parseInt(countMatch[2], 10) : 1, 1, 11);
  if (!countMatch && explicitOutMatch && explicitInMatch) {
    outer = clampInt(wordToNumber(explicitOutMatch[1]), 1, 11);
    inner = clampInt(wordToNumber(explicitInMatch[1]), 1, 11);
  } else if (!countMatch && !hasExplicitInsideOutside && hasExplicitColorCounts) {
    const firstTeam = teamOrder[0];
    const secondTeam = teamOrder[1];
    if (firstTeam && colorSplits[firstTeam]?.total) {
      outer = clampInt(colorSplits[firstTeam]!.total, 1, 11);
    }
    if (secondTeam && colorSplits[secondTeam]?.total) {
      inner = clampInt(colorSplits[secondTeam]!.total, 1, 11);
    }
  }
  const stripped = raw.replace(new RegExp(countRegexSource, 'g'), ' ');

  const moduleMatch = stripped.match(
    /(?<![\d.])\b(un|una|uno|dos|tres|cuatro|cinco|seis|[1-9])\s+(?:(?!comodin)[a-z]+\s+){0,2}?rondos?\b/
  );
  const modules = clampInt(moduleMatch ? wordToNumber(moduleMatch[1]) : 1, 1, MAX_RONDO_MODULES);

  const noJokersExplicit =
    /\b(?:sin\s+comodines?|0\s+comodines?|cero\s+comodines?|ningun\s+comodin|no\s+(?:usar|poner|colocar)\s+comodines?)\b/.test(
      raw
    );
  const jokerSides: Array<'top' | 'bottom' | 'left' | 'right'> = [];
  if (
    /\b(?:borde\s+superior|lado\s+superior|comod[ií]?n(?:es)?\s+(?:de\s+|por\s+|en\s+)?arriba|arriba\s+y\s+abajo)\b/.test(
      raw
    )
  ) {
    jokerSides.push('top');
  }
  if (
    /\b(?:borde\s+inferior|lado\s+inferior|comod[ií]?n(?:es)?\s+(?:de\s+|por\s+|en\s+)?abajo|arriba\s+y\s+abajo)\b/.test(
      raw
    )
  ) {
    jokerSides.push('bottom');
  }
  if (
    /\b(?:lado\s+izquierdo|borde\s+izquierdo|comod[ií]?n(?:es)?\s+(?:a\s+la\s+|por\s+la\s+|en\s+la\s+)?izquierda)\b/.test(
      raw
    )
  ) {
    jokerSides.push('left');
  }
  if (
    /\b(?:lado\s+derecho|borde\s+derecho|comod[ií]?n(?:es)?\s+(?:a\s+la\s+|por\s+la\s+|en\s+la\s+)?derecha)\b/.test(
      raw
    )
  ) {
    jokerSides.push('right');
  }

  const withGoalkeepers =
    /(?:\+\s*(?:2\s+)?(?:arqueros?|porteros?)\b|\bcon\s+(?:2\s+)?(?:arqueros?|porteros?)\b|\b(?:un\s+)?(?:arquero|portero)\s+en\s+cada\s+arco\b|\barqueros?\s+en\s+(?:cada|ambos|los\s+dos)\s+arcos?\b)/.test(
      raw
    );
  const goalkeepersIncluded = /\b(?:arqueros?|porteros?)\s+incluid[oa]s?\b/.test(raw);
  const allInsideBox =
    /\b(?:todos\s+(?:los\s+jugadores\s+)?(?:van\s+|estan\s+|juegan\s+)?(?:por\s+)?(?:dentro|adentro)(?:\s+del?\s+(?:cuadro|cuadrado|rectangulo|rondo|espacio|poligono|zona))?|ambos\s+equipos\s+(?:por\s+)?(?:dentro|adentro)|(?:los\s+)?(?:dos|2)\s+equipos\s+(?:por\s+)?(?:dentro|adentro)|(?<!\d)\d{1,2}\s*(?:v|vs\.?|contra)\s*\d{1,2}(?!\d)\s+(?:todos\s+)?(?:por\s+)?(?:dentro|adentro))\b/.test(
      raw
    );

  // Neutral jokers placed INSIDE ("+ 1 por dentro", "con 1 comodin dentro del rondo", "en el medio",
  // "1 comodin interior/central", "2 comodines internos", "segundo comodin neutral en espacio interior")
  // vs OUTSIDE ("por fuera", "afuera", "externo", "exterior", "comodines exteriores en amplitud").
  // Do NOT misread "rondo 4 afuera y 2 adentro" (where "2 adentro" already defined inner defenders) as inside jokers,
  // and do NOT misread "en el medio de cada lado" (edge midpoint) as interior!
  const consumedExplicitInsideOutside = !countMatch && Boolean(explicitOutMatch && explicitInMatch);
  const insideQualifierRe =
    /\b(?:por\s+dentro|adentro|dentro(?:\s+del?\s+(?:rondo|espacio|cuadrado|cuadro|rectangulo|triangulo|rombo|circulo|poligono|zona))?|intern[oa]s?|interior(?:es)?|central(?:es)?|(?:en|al|por)\s+el\s+medio(?!\s+de\s+(?:cada|los|las|un|una)\s+(?:lados?|aristas?|bordes?|bandas?))|del\s+medio(?!\s+de\s+(?:cada|los|las)\s+(?:lados?|aristas?))|(?:(?:en|al|del?)\s+(?:el\s+)?)?centro(?:\s+del?\s+(?:rondo|espacio|cuadrado|cuadro|rectangulo|triangulo|rombo|circulo|poligono|zona))?)\b/;
  const outsideQualifierRe =
    /\b(?:por\s+fuera|afuera|fuera(?:\s+del?\s+(?:rondo|espacio|cuadrado|cuadro|rectangulo|triangulo|rombo|circulo|poligono|zona))?|extern[oa]s?|exterior(?:es)?|en\s+amplitud|en\s+(?:las\s+)?bandas?|bandas?\s+opuest[oa]s?|laterales?\s+opuest[oa]s?)\b/;
  const stripPerimeterPlayerMentions = (s: string): string =>
    s
      .replace(
        /\b(?:(?:a|con|hacia|para|de)\s+)?(?:los\s+|las\s+|sus\s+)?(?:jugadores?|companeros?|poseedores?|atacantes?|apoyos?\s+del\s+perimetro)\s+exterior(?:es)?\b/g,
        ' '
      )
      .replace(/\b(?:a|con|hacia|para)\s+los\s+exterior(?:es)?\b/g, ' ');
  const jokerAmplitude =
    /\b(?:comodines?\s+exteriores?\s+en\s+amplitud|exteriores?\s+en\s+amplitud|amplitud\s+con\s+comodines?|bandas?\s+opuest[oa]s?|laterales?\s+opuest[oa]s?)\b/.test(
      raw
    ) ||
    (outsideQualifierRe.test(stripPerimeterPlayerMentions(raw)) && /\bamplitud\b/.test(raw));

  let insideJokers = 0;
  let jokers = 0;
  let sawExplicitInsideJoker = false;
  let sawExplicitOutsideJoker = false;

  if (!noJokersExplicit) {
    const jokerMentionRe =
      /(?:\b(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|segundo|segunda|tercer|tercero|tercera|2do|2o|3ro|3o|\d{1,2})\s+)?comodin(es)?\b/g;
    let jm: RegExpExecArray | null;
    let sawExplicitMention = false;
    let explicitInsideCount = 0;
    let explicitOutsideCount = 0;
    let unspecifiedExplicitNumCount = 0;
    let unspecifiedBareCount = 0;

    const parseJokerTokenCount = (tok: string): number => {
      if (tok === 'segundo' || tok === 'segunda' || tok === '2do' || tok === '2o') return 2;
      if (tok === 'tercer' || tok === 'tercero' || tok === 'tercera' || tok === '3ro' || tok === '3o') return 3;
      return wordToNumber(tok);
    };

    while ((jm = jokerMentionRe.exec(stripped)) !== null) {
      sawExplicitMention = true;
      const isPlural = Boolean(jm[2]);
      const hasExplicitNum = Boolean(jm[1]);
      const count = jm[1]
        ? clampInt(parseJokerTokenCount(jm[1]), 1, 11)
        : isPlural
          ? Math.max(2, jokerSides.length)
          : 1;

      // Inspect the local clause around this specific joker mention so
      // "1 comodin dentro del rondo y 2 comodines exteriores" classifies each independently,
      // while avoiding false outside matches on references to perimeter players ("con los jugadores exteriores").
      const afterFull = stripped.slice(jm.index + jm[0].length);
      const afterLocal =
        afterFull.split(/[,.;\n]|\b(?:y|con|\+)\s+(?:un|una|uno|dos|tres|cuatro|cinco|seis|\d{1,2})\b/)[0] ||
        '';
      const beforeFull = stripped.slice(Math.max(0, jm.index - 28), jm.index);
      const beforeLocal = beforeFull.split(/[,.;\n]/).pop() || '';
      const immediateWindow = stripPerimeterPlayerMentions(`${beforeLocal} ${afterLocal.slice(0, 44)}`);
      const localWindow = stripPerimeterPlayerMentions(`${beforeLocal} ${afterLocal}`);

      const isInsideImmediate = insideQualifierRe.test(immediateWindow);
      const isOutsideImmediate = outsideQualifierRe.test(immediateWindow);
      const isInsideLocal = isInsideImmediate || insideQualifierRe.test(localWindow);
      const isOutsideLocal = isInsideImmediate && !isOutsideImmediate
        ? false
        : isOutsideImmediate || outsideQualifierRe.test(localWindow);

      if (isInsideLocal && !isOutsideLocal && !hasInteriorVsWithExterior) {
        explicitInsideCount = clampInt(Math.max(explicitInsideCount, count), 0, 11);
        sawExplicitInsideJoker = true;
      } else if (isOutsideLocal || (jokerSides.length > 0 && !isInsideLocal)) {
        explicitOutsideCount = clampInt(
          Math.max(explicitOutsideCount, count, jokerSides.length),
          0,
          11
        );
        sawExplicitOutsideJoker = true;
      } else if (hasExplicitNum) {
        unspecifiedExplicitNumCount = clampInt(Math.max(unspecifiedExplicitNumCount, count), 0, 11);
      } else {
        unspecifiedBareCount = clampInt(Math.max(unspecifiedBareCount, count), 0, 11);
      }
    }

    if (sawExplicitInsideJoker && !sawExplicitOutsideJoker) {
      // Strictly interior jokers requested: ignore unqualified anaphoric mentions ("los comodines", "el comodín")
      // so zero phantom exterior jokers are ever fabricated alongside interior jokers.
      insideJokers = clampInt(Math.max(explicitInsideCount, unspecifiedExplicitNumCount), 0, 11);
      jokers = 0;
    } else if (sawExplicitOutsideJoker && !sawExplicitInsideJoker) {
      insideJokers = 0;
      jokers = clampInt(Math.max(explicitOutsideCount, unspecifiedExplicitNumCount), 0, 11);
    } else if (sawExplicitInsideJoker && sawExplicitOutsideJoker) {
      insideJokers = clampInt(explicitInsideCount, 0, 11);
      jokers = clampInt(explicitOutsideCount, 0, 11);
    } else if (sawExplicitMention) {
      // Default OK-01 behavior: neutral joker(s) without interior/exterior qualifier sit outside.
      insideJokers = 0;
      jokers = clampInt(Math.max(unspecifiedExplicitNumCount, unspecifiedBareCount), 0, 11);
    }

    // Also support shorthand "+ 1 por dentro" / "con 1 en el medio" / "con 1 adentro" without repeating "comodin"
    if (!sawExplicitMention && !hasInteriorVsWithExterior && !consumedExplicitInsideOutside) {
      const shorthandInsideMatch = stripped.match(
        /(?:\+|con)\s*(un|una|uno|dos|tres|cuatro|cinco|seis|\d{1,2})\s+(?:por\s+dentro|adentro|dentro(?:\s+del?\s+(?:rondo|espacio|cuadrado|cuadro|rectangulo|triangulo|rombo|circulo|poligono|zona))?|(?:en|al|por)\s+el\s+medio(?!\s+de\s+(?:cada|los|las|un|una)\s+(?:lados?|aristas?|bordes?|bandas?))|(?:en|al)\s+el\s+centro|central(?:es)?|intern[oa]s?|interior(?:es)?)\b/
      );
      if (shorthandInsideMatch) {
        insideJokers = clampInt(wordToNumber(shorthandInsideMatch[1]), 0, 11);
        sawExplicitInsideJoker = true;
      }
    }
  }

  const explicitlyAddsJokers = !noJokersExplicit && promptExplicitlyAddsExtraJokers(raw);
  const explicitJokerPlacement: 'inside' | 'outside' | 'both' | undefined =
    sawExplicitInsideJoker && sawExplicitOutsideJoker
      ? 'both'
      : sawExplicitInsideJoker
        ? 'inside'
        : sawExplicitOutsideJoker
          ? 'outside'
          : undefined;

  const jokerColor: string | undefined =
    !noJokersExplicit && /\bcomodin/.test(raw)
      ? /\b(?:celestes?|cian|cyan)\b/.test(raw)
        ? '#38bdf8'
        : /\b(?:verdes?|lima)\b/.test(raw)
          ? '#4ade80'
          : /\b(?:amarill[oa]s?|neon)\b/.test(raw)
            ? '#facc15'
            : /\bnaranj[oa]s?\b/.test(raw)
              ? '#fb923c'
              : undefined
      : undefined;

  // Parse interior teams & exterior colored/interleaved sequence for interior_vs_with_exterior
  const interiorTeams: Array<{ team: 'A' | 'B' | 'C' | 'D'; count: number }> = [];
  let exteriorColoredSequence: Array<'A' | 'B' | 'C' | 'D'> = [];

  if (hasInteriorVsWithExterior) {
    if (interiorColoredVsMatch) {
      const c1 = clampInt(wordToNumber(interiorColoredVsMatch[1]), 1, 8);
      const t1 = colorTokenToTeam(interiorColoredVsMatch[2]) ?? 'A';
      const c2 = clampInt(wordToNumber(interiorColoredVsMatch[3]), 1, 8);
      const t2 = colorTokenToTeam(interiorColoredVsMatch[4]) ?? (t1 === 'A' ? 'B' : 'A');
      interiorTeams.push({ team: t1, count: c1 }, { team: t2, count: c2 });
    } else if (interiorNumericVsMatch) {
      const c1 = clampInt(parseInt(interiorNumericVsMatch[1], 10), 1, 8);
      const c2 = clampInt(parseInt(interiorNumericVsMatch[2], 10), 1, 8);
      interiorTeams.push({ team: 'A', count: c1 }, { team: 'B', count: c2 });
    }

    // Inspect the exterior clause (after "por fuera" / "afuera") for colored exterior supports
    const exteriorTailMatch = raw.match(/(?:por\s+fuera|afuera)(.*)$/);
    const exteriorTail = exteriorTailMatch ? exteriorTailMatch[1] : '';
    const colorCountRegex =
      /\b(un|una|uno|dos|tres|cuatro|cinco|seis|[1-6])\s+(azul(?:es)?|roj[oa]s?|amarill[oa]s?|violetas?)\b/g;
    const extCounts: Array<{ team: 'A' | 'B' | 'C' | 'D'; count: number }> = [];
    let extMatch: RegExpExecArray | null;
    while ((extMatch = colorCountRegex.exec(exteriorTail)) !== null) {
      const t = colorTokenToTeam(extMatch[2]);
      if (!t) continue;
      extCounts.push({ team: t, count: clampInt(wordToNumber(extMatch[1]), 1, 6) });
    }

    if (extCounts.length > 0) {
      const interleaved =
        /\b(?:intercalad[oa]s?|alternad[oa]s?|un\s+azul\s+un[oa]?\s+rojo|un[oa]?\s+rojo\s+un\s+azul)\b/.test(
          raw
        );
      exteriorColoredSequence = buildExteriorColoredSequence(extCounts, interleaved);
      // Colored exterior supports replace neutral orange jokers
      jokers = 0;
    } else if (jokers === 0 && explicitOutMatch) {
      jokers = clampInt(wordToNumber(explicitOutMatch[1]), 1, 6);
    }
    insideJokers = 0;
  }

  const playersPerTeamMatch = raw.match(
    /\bde\s+(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|\d{1,2})\s+jugadores?\b/
  );
  const playersPerTeam = playersPerTeamMatch
    ? clampInt(wordToNumber(playersPerTeamMatch[1]), 1, 11)
    : null;

  // Word-safe shape detection so tactical terms like "circulación" or "triangulación"
  // NEVER mutate a base square/rectangle into an octagon ('circle') or triangle!
  const shapeCircleRe =
    /\b(?:circulos?|redond[oa]s?|anillos?|octogon[oa]s?|octagon[oa]s?|(?:rondo|espacio|figura|forma|zona)\s+circular)\b/;
  const shapeHexRe = /\b(?:hexagonos?|hexagonal(?:es)?)\b/;
  const shapePentRe = /\b(?:pentagonos?|pentagonal(?:es)?)\b/;
  const shapeTriRe =
    /\b(?:triangulos?|(?:rondo|espacio|figura|forma|zona)\s+triangular)\b/;
  const shapeDiamondRe = /\b(?:rombos?|romboidal(?:es)?|diamantes?)\b/;
  const shapeRectRe = /\b(?:rectangulos?|rectangular(?:es)?)\b/;
  const shapeSquareRe = /\b(?:cuadrados?|cuadrangular(?:es)?)\b/;

  const explicitShape =
    shapeCircleRe.test(raw) ||
    shapeHexRe.test(raw) ||
    shapePentRe.test(raw) ||
    shapeTriRe.test(raw) ||
    shapeDiamondRe.test(raw) ||
    shapeRectRe.test(raw) ||
    shapeSquareRe.test(raw);
  const shape: RondoShape = shapeCircleRe.test(raw)
    ? 'circle'
    : shapeHexRe.test(raw)
      ? 'hexagon'
      : shapePentRe.test(raw)
        ? 'pentagon'
        : shapeTriRe.test(raw)
          ? 'triangle'
          : shapeDiamondRe.test(raw)
            ? 'diamond'
            : shapeRectRe.test(raw)
              ? 'rectangle'
              : 'square';

  // If user requested a triangular rondo without specifying NvM, default outer count to 3 (matching its 3 sides/vertices)
  if (!countMatch && !hasExplicitInsideOutside && !hasExplicitColorCounts && shape === 'triangle') {
    outer = 3;
  }

  const explicitBetweenVertices =
    /\b(?:entre\s+(?:los\s+)?(?:conos?|vertices?|esquinas?)|en\s+(?:el\s+)?medio\s+de\s+(?:cada|los)\s+(?:lados?|aristas?)|en\s+(?:la\s+)?mitad\s+de\s+(?:cada|los)\s+(?:lados?|aristas?)|puntos?\s+medios?\s+de\s+(?:cada\s+|los\s+)?(?:lados?|aristas?))\b/.test(
      raw
    );
  const explicitOnVertices =
    /\b(?:en\s+(?:los?|las?|cada)\s+(?:conos?|vertices?|esquinas?|puntas?)|sobre\s+(?:los?|las?)\s+(?:conos?|vertices?|esquinas?)|en\s+(?:vertices?|esquinas?))\b/.test(
      raw
    );
  const onVertices = !explicitBetweenVertices && explicitOnVertices;
  const explicitVertexRule = explicitBetweenVertices || explicitOnVertices;
  const jokersOnEdgeMidpoints = Boolean(
    jokers > 0 &&
      explicitBetweenVertices &&
      (hasExplicitExterior ||
        /\bfuera(?:\s+del?\s+(?:rondo|espacio|cuadrado|cuadro|rectangulo|triangulo|rombo|circulo|poligono|zona))?\b/.test(
          raw
        ))
  );

  const swapRule =
    /(que\s+(?:toca|pasa)[^.,;]{0,25}sale|de\s+afuera\s+entra|el\s+de\s+afuera|intercambi)/.test(
      raw
    );
  if (
    !noJokersExplicit &&
    swapRule &&
    jokers === 0 &&
    insideJokers === 0 &&
    exteriorColoredSequence.length === 0
  ) {
    jokers = 1;
  }

  // Convention "N vs N + arqueros": N outfield + 1 GK per team, UNLESS "arqueros incluidos" is stated
  if (withGoalkeepers && goalkeepersIncluded && outer >= 2 && inner >= 2) {
    outer = Math.max(1, outer - 1);
    inner = Math.max(1, inner - 1);
  }

  const pressureRotation =
    /(?:cambi[ao]\s+de\s+rol|el\s+que\s+pierde\s+entra|rotan\s+(?:los\s+)?(?:presion|defens|roles)|rotacion\s+de\s+(?:presion|defens|roles)|intercambio\s+de\s+roles)/.test(
      raw
    );
  const finalization =
    requiresFinishingShot(raw) ||
    /(al\s+arco|a\s+gol|terminar\s+(?:en|con)\s+(?:gol|arco))/.test(raw);

  const rawFullPitchWord = /\b(?:cancha\s+completa|campo\s+completo|campo\s+entero)\b/.test(raw);
  const pitchHint: 'f11' | 'f9' | null = /cancha\s*(?:de\s*)?11\b|futbol\s*11|\bf11\b/.test(raw)
    ? 'f11'
    : /cancha\s*(?:de\s*)?9\b|futbol\s*9|\bf9\b/.test(raw)
      ? 'f9'
      : hasHorizontalZonesTrigger && rawFullPitchWord
        ? 'f11'
        : null;

  const explicitPitchRequested =
    pitchHint !== null ||
    /\b(?:media\s+cancha|mitad\s+de\s+cancha|cancha\s+completa|campo\s+completo|campo\s+entero)\b/.test(
      raw
    );

  // Build isolated GridQuadrantsSpec ONLY when hasGridTrigger is true
  let gridSpec: GridQuadrantsSpec | undefined;
  if (hasGridTrigger) {
    let rows = 2;
    let cols = 2;
    const explicitRowsColsMatch = raw.match(
      /(?<!\d)([1-6])\s*filas?\s*(?:[x×]|por)\s*([1-6])\s*columnas?(?!\d)/
    );
    const explicitColsRowsMatch = raw.match(
      /(?<!\d)([1-6])\s*columnas?\s*(?:[x×]|por)\s*([1-6])\s*filas?(?!\d)/
    );
    if (explicitRowsColsMatch) {
      rows = clampInt(parseInt(explicitRowsColsMatch[1], 10), 1, 6);
      cols = clampInt(parseInt(explicitRowsColsMatch[2], 10), 1, 6);
    } else if (explicitColsRowsMatch) {
      cols = clampInt(parseInt(explicitColsRowsMatch[1], 10), 1, 6);
      rows = clampInt(parseInt(explicitColsRowsMatch[2], 10), 1, 6);
    } else if (hasValidMatrixDim && matrixDimMatch) {
      // Tactical convention on horizontal pitch: NxM (e.g. 4x3) => N columns x M rows (4 cols x 3 rows = 12 zones)
      cols = clampInt(parseInt(matrixDimMatch[1], 10), 1, 6);
      rows = clampInt(parseInt(matrixDimMatch[2], 10), 1, 6);
    } else if (quadrantCountMatch) {
      const qTok = quadrantCountMatch[1];
      const qNum = qTok === 'doce' ? 12 : wordToNumber(qTok);
      if (qNum === 4) {
        rows = 2;
        cols = 2;
      } else if (qNum === 6) {
        rows = 2;
        cols = 3;
      } else if (qNum === 8) {
        rows = 2;
        cols = 4;
      } else if (qNum === 9) {
        rows = 3;
        cols = 3;
      } else if (qNum === 12) {
        rows = 3;
        cols = 4;
      }
    }

    const oppositeDiagonal =
      /\b(?:cuadrantes?\s+opuestos?|en\s+diagonal|diagonales?\s+opuest[oa]s?)\b/.test(raw);
    const perCellPhrase =
      /\b(?:en\s+cada\s+(?:cuadrante|zona|celda|cuadro|sector)|por\s+(?:cuadrante|zona|celda|cuadro|sector)|repartidos?\s+en\s+(?:los\s+|las\s+)?(?:cuadrantes?|zonas?|celdas?))\b/.test(
        raw
      );
    const perQuadrantPairs = perCellPhrase;
    const perCellVs = Boolean(countMatch && perCellPhrase);
    const centerJoker =
      /\b(?:comodin(?:es)?\s+(?:en\s+el\s+centro|en\s+el\s+cruce|central)|en\s+el\s+cruce\s+central)\b/.test(
        raw
      );

    // Capture "+ 2" jokers when written without the word "comodin" (e.g. "2v2 + 2 en 2x2")
    if (!noJokersExplicit && jokers === 0 && !centerJoker) {
      const plusNumMatch = stripped.match(/\+\s*(un|una|uno|dos|tres|cuatro|cinco|seis|[1-6])\b/);
      if (plusNumMatch) {
        jokers = clampInt(wordToNumber(plusNumMatch[1]), 0, 6);
      }
    }

    // Parse exterior supports count and optional colored/interleaved sequence for grids
    const extSupportMatch = noJokersExplicit
      ? null
      : stripped.match(
          /\b(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|\d{1,2})\s+(?:apoyos?|comodines?)\s+(?:por\s+fuera|afuera|exteriores?|en\s+los\s+lados)\b/
        );
    const exteriorSupportsCount = noJokersExplicit
      ? 0
      : extSupportMatch
        ? clampInt(wordToNumber(extSupportMatch[1]), 0, 12)
        : /\b(?:comodines?\s+en\s+los\s+lados|apoyos?\s+(?:por\s+fuera|afuera))\b/.test(raw)
          ? Math.max(jokers, 4)
          : 0;

    if (exteriorColoredSequence.length === 0) {
      const exteriorTailMatch = raw.match(/(?:por\s+fuera|afuera|en\s+los\s+lados)(.*)$/);
      const exteriorTail = exteriorTailMatch ? exteriorTailMatch[1] : '';
      const colorCountRegex =
        /\b(un|una|uno|dos|tres|cuatro|cinco|seis|[1-6])\s+(azul(?:es)?|roj[oa]s?|amarill[oa]s?|violetas?)\b/g;
      const extCounts: Array<{ team: 'A' | 'B' | 'C' | 'D'; count: number }> = [];
      let extMatch: RegExpExecArray | null;
      while ((extMatch = colorCountRegex.exec(exteriorTail)) !== null) {
        const t = colorTokenToTeam(extMatch[2]);
        if (!t) continue;
        extCounts.push({ team: t, count: clampInt(wordToNumber(extMatch[1]), 1, 6) });
      }
      if (extCounts.length > 0) {
        const interleaved =
          /\b(?:intercalad[oa]s?|alternad[oa]s?|un\s+azul\s+un[oa]?\s+rojo|un[oa]?\s+rojo\s+un\s+azul)\b/.test(
            raw
          );
        exteriorColoredSequence = buildExteriorColoredSequence(extCounts, interleaved);
      }
    }

    gridSpec = {
      rows,
      cols,
      oppositeDiagonal,
      perQuadrantPairs,
      perCellVs,
      centerJoker,
      exteriorSupportsCount,
      hasExplicitNumericVs: Boolean(countMatch),
    };
  }

  // Build isolated HorizontalZonesSpec ONLY when hasHorizontalZonesTrigger is true
  let horizontalZonesSpec: HorizontalZonesSpec | undefined;
  if (hasHorizontalZonesTrigger) {
    const zMatch = raw.match(
      /\b(dos|tres|cuatro|cinco|[2-5])\s+(?:zonas?|franjas?)\s+horizontales?\b/
    );
    const zoneCount = zMatch ? clampInt(wordToNumber(zMatch[1]), 2, 5) : 3;
    const withCenterVerticalLine =
      /\b(?:linea\s+vertical\s+(?:al\s+|en\s+el\s+)?medio|linea\s+central\s+vertical|vertical\s+(?:al\s+|en\s+el\s+)?medio)\b/.test(
        raw
      );
    const withGoalkeepers =
      /\b(?:con\s+arqueros?|con\s+porteros?|arqueros?\s+en\s+(?:los\s+|sus\s+)?arcos?)\b/.test(raw);
    horizontalZonesSpec = {
      zoneCount,
      withCenterVerticalLine,
      withGoalkeepers,
    };
  }

  const threeRectSpec = hasThreeRects ? parseThreeRectanglesExplicitSpec(raw) : undefined;
  // In 3-rectangles with a yellow 3rd team ('C'), never duplicate yellows as neutral jokers
  if (
    hasThreeRects &&
    threeRectSpec &&
    !/\bcomodin(?:es)?\b|\bjokers?\b/.test(raw)
  ) {
    jokers = 0;
    insideJokers = 0;
  }

  const layoutMode: RondoLayoutMode = hasHorizontalZonesTrigger
    ? 'horizontal_zones'
    : hasGridTrigger
      ? 'grid_quadrants'
      : hasThreeRects
        ? 'three_rectangles_corridor'
        : hasInteriorVsWithExterior
          ? 'interior_vs_with_exterior'
          : (teamOrder.length >= 3 || hasReducedWithColorCounts) && !hasRondoWord
            ? 'four_team_reduced'
            : 'standard';

  return {
    layoutMode,
    modules,
    shape,
    outer,
    inner,
    jokers,
    insideJokers,
    interiorTeams,
    exteriorColoredSequence,
    hasExplicitExterior,
    onVertices,
    teamOrder,
    playersPerTeam,
    colorSplits,
    swapRule,
    pressureRotation,
    finalization,
    pitchHint,
    explicitPitchRequested,
    ...(noJokersExplicit ? { noJokersExplicit: true } : {}),
    ...(jokerColor ? { jokerColor } : {}),
    ...(withGoalkeepers ? { withGoalkeepers: true } : {}),
    ...(goalkeepersIncluded ? { goalkeepersIncluded: true } : {}),
    ...(allInsideBox ? { allInsideBox: true } : {}),
    ...(jokerSides.length > 0 ? { jokerSides } : {}),
    ...(jokerAmplitude ? { jokerAmplitude: true } : {}),
    ...(jokersOnEdgeMidpoints ? { jokersOnEdgeMidpoints: true } : {}),
    ...(Boolean(countMatch || hasExplicitInsideOutside) ? { explicitVsCount: true } : {}),
    ...(explicitShape ? { explicitShape: true } : {}),
    ...(explicitVertexRule ? { explicitVertexRule: true } : {}),
    ...(explicitlyAddsJokers ? { explicitlyAddsJokers: true } : {}),
    ...(explicitJokerPlacement ? { explicitJokerPlacement } : {}),
    ...(threeRectSpec ? { threeRectSpec } : {}),
    ...(gridSpec ? { gridSpec } : {}),
    ...(horizontalZonesSpec ? { horizontalZonesSpec } : {}),
  };
}

/**
 * Merges a Variant's RondoSpec onto its Base RondoSpec with strict additive inheritance:
 * - Never drops attackers (`outer`), defenders (`inner`), or interior/exterior jokers from Base
 *   unless explicitly removed.
 * - Never duplicates an existing Base joker (`C1` outside + `C2` inside) when the Variant merely
 *   references or relocates the existing joker without explicitly requesting additional jokers.
 * - Preserves Base `shape` and `onVertices` unless explicitly overridden by the Variant prompt.
 */
export function mergeVariantRondoSpecWithBase(
  base: RondoSpec,
  variant: RondoSpec
): RondoSpec {
  const outer = variant.explicitVsCount ? Math.max(base.outer, variant.outer) : base.outer;
  const inner = variant.explicitVsCount ? Math.max(base.inner, variant.inner) : base.inner;
  const baseTotalJokers = base.insideJokers + base.jokers;
  const variantTotalJokers = variant.insideJokers + variant.jokers;

  let insideJokers = 0;
  let jokers = 0;
  if (variant.noJokersExplicit) {
    insideJokers = 0;
    jokers = 0;
  } else if (baseTotalJokers > 0) {
    if (variant.explicitJokerPlacement === 'both') {
      insideJokers = Math.max(base.insideJokers, variant.insideJokers);
      jokers = Math.max(base.jokers, variant.jokers);
    } else if (variant.explicitJokerPlacement === 'inside') {
      // Variant explicitly specifies ONLY interior jokers (e.g. "2 comodines internos",
      // "segundo comodín neutral en espacio interior") without mentioning exterior jokers:
      // render strictly those interior jokers and 0 exterior (zero Base exterior leakage!).
      insideJokers = Math.max(baseTotalJokers, variant.insideJokers);
      jokers = 0;
    } else if (variant.explicitJokerPlacement === 'outside') {
      if (base.insideJokers > 0 && variant.explicitlyAddsJokers) {
        insideJokers = base.insideJokers;
        jokers = Math.max(base.jokers, variant.jokers);
      } else {
        insideJokers = 0;
        jokers = Math.max(baseTotalJokers, variant.jokers);
      }
    } else if (variant.explicitlyAddsJokers || variantTotalJokers > baseTotalJokers) {
      // Variant explicitly increased joker count without changing placement
      insideJokers = Math.max(base.insideJokers, variant.insideJokers);
      jokers = Math.max(base.jokers, variant.jokers);
    } else {
      // Variant either didn't mention jokers or referred to the existing Base joker without
      // an explicit placement change -> preserve Base's exact interior/exterior split!
      insideJokers = base.insideJokers;
      jokers = base.jokers;
    }
  } else {
    insideJokers = variant.insideJokers;
    jokers = variant.jokers;
  }

  const mergedSides =
    variant.jokerSides && variant.jokerSides.length > 0
      ? variant.jokerSides
      : base.jokerSides;

  const mergedLayoutMode: RondoLayoutMode =
    variant.layoutMode === 'standard' ? base.layoutMode : variant.layoutMode;

  return {
    ...base,
    ...variant,
    layoutMode: mergedLayoutMode,
    modules: Math.max(base.modules, variant.modules),
    shape: variant.explicitShape ? variant.shape : base.shape,
    onVertices: variant.explicitVertexRule ? variant.onVertices : base.onVertices,
    outer,
    inner,
    insideJokers,
    jokers,
    hasExplicitExterior:
      jokers > 0 || (insideJokers === 0 && (base.hasExplicitExterior || variant.hasExplicitExterior)),
    allInsideBox: Boolean(base.allInsideBox || variant.allInsideBox),
    jokerAmplitude: Boolean(base.jokerAmplitude || variant.jokerAmplitude),
    jokersOnEdgeMidpoints: Boolean(base.jokersOnEdgeMidpoints || variant.jokersOnEdgeMidpoints),
    ...(variant.gridSpec
      ? { gridSpec: variant.gridSpec }
      : base.gridSpec
        ? { gridSpec: base.gridSpec }
        : {}),
    ...(mergedSides && mergedSides.length > 0 ? { jokerSides: mergedSides } : {}),
    ...(variant.jokerColor || base.jokerColor
      ? { jokerColor: variant.jokerColor || base.jokerColor }
      : {}),
  };
}

/** Real-world pitch dimensions (meters) used for exact distance computation. */
export function getPitchDimensionsMeters(mode: PitchMode): { lengthM: number; widthM: number } {
  switch (getBasePitchMode(mode)) {
    case 'f11':
      return { lengthM: 105, widthM: 68 };
    case 'f9':
      return { lengthM: 75, widthM: 50 };
    case 'media':
      return { lengthM: 52.5, widthM: 68 };
    case 'area':
      return { lengthM: 36, widthM: 56 };
    default:
      return { lengthM: 50, widthM: 35 };
  }
}

/** Distance in meters between two normalized (0..100) pitch points. */
export function distanceMeters(a: Vec, b: Vec, mode: PitchMode): number {
  const { lengthM, widthM } = getPitchDimensionsMeters(mode);
  return Math.hypot(((a.x - b.x) * lengthM) / 100, ((a.y - b.y) * widthM) / 100);
}

const SHAPE_SIDES: Readonly<Record<RondoShape, number>> = {
  square: 4,
  rectangle: 4,
  diamond: 4,
  triangle: 3,
  pentagon: 5,
  hexagon: 6,
  circle: 8,
};

const SHAPE_START_ANGLE: Readonly<Record<RondoShape, number>> = {
  square: Math.PI / 4,
  rectangle: Math.PI / 4,
  diamond: 0,
  triangle: -Math.PI / 2,
  pentagon: -Math.PI / 2,
  hexagon: 0,
  circle: 0,
};

const SHAPE_DEFAULT_SIDE_M: Readonly<Record<RondoShape, number>> = {
  square: 8,
  rectangle: 9,
  diamond: 8,
  triangle: 9,
  pentagon: 7,
  hexagon: 6.5,
  circle: 5.2,
};

const vAdd = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
const vSub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const vScale = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k });
const vLen = (a: Vec): number => Math.hypot(a.x, a.y);
const vLerp = (a: Vec, b: Vec, t: number): Vec => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const vUnit = (a: Vec): Vec => {
  const l = vLen(a);
  return l < 1e-6 ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
};

interface ModuleGeometry {
  index: number;
  center: Vec; // normalized
  sideM: number;
  radiusM: number;
  inradiusM: number;
  vertices: Vec[]; // meters, relative to center (cones go strictly here)
  ringSlots: Vec[]; // meters, relative to center (between vertices by default)
  jokerBases: Array<{ base: Vec; tangent: Vec; mid: Vec }>;
  presserBases: Vec[];
}

interface Cell {
  cx: number;
  cy: number;
  wM: number;
  hM: number;
}

/**
 * Distributes `count` perimeter players along the polygon edges.
 * - By default (`onVertices = false`), players are placed equidistantly along segments
 *   STRICTLY BETWEEN vertices (midpoints when `count === sides`, or `(j+1)/(k+1)` along
 *   each edge when `count !== sides`), never overlapping any corner cone.
 * - When `onVertices = true` ("en los conos" / "en los vértices"), starts at vertex 0.
 */
export function samplePerimeter(
  vertices: Vec[],
  count: number,
  onVertices = false
): Vec[] {
  const sides = vertices.length;
  if (sides === 0 || count <= 0) return [];

  const edges = vertices.map((v, i) => {
    const b = vertices[(i + 1) % sides];
    return { a: v, b, len: vLen(vSub(b, v)) };
  });
  const total = edges.reduce((acc, e) => acc + e.len, 0);

  if (onVertices) {
    // Exact polygon vertices for any shape (square, rectangle, triangle, diamond, pentagon, hexagon, circle)
    if (count <= sides) {
      return Array.from({ length: count }, (_, i) => {
        const vIdx = Math.floor((i * sides) / count) % sides;
        return { x: vertices[vIdx].x, y: vertices[vIdx].y };
      });
    }
    // More players than vertices: place on ALL exact vertices first, then midpoints of longest edges
    const points: Vec[] = vertices.map((v) => ({ x: v.x, y: v.y }));
    const sortedEdgeIndices = edges
      .map((e, idx) => ({ idx, len: e.len }))
      .sort((a, b) => b.len - a.len);
    const extra = count - sides;
    for (let j = 0; j < extra; j++) {
      const e = edges[sortedEdgeIndices[j % sortedEdgeIndices.length].idx];
      const frac = extra > sides ? (Math.floor(j / sides) + 1) / (Math.ceil(extra / sides) + 1) : 0.5;
      points.push(vLerp(e.a, e.b, frac));
    }
    return points;
  }

  // Default: strictly between vertices (never on corner cones)
  if (count === sides) {
    return edges.map((e) => vLerp(e.a, e.b, 0.5));
  }

  // Apportion players across edges proportionally to edge length (largest-remainder method)
  const quotas = edges.map((e) => (total > 1e-9 ? (e.len / total) * count : count / sides));
  const counts = quotas.map((q) => Math.floor(q));
  let assigned = counts.reduce((acc, c) => acc + c, 0);
  const remainders = quotas
    .map((q, idx) => ({ idx, rem: q - counts[idx], len: edges[idx].len }))
    .sort((a, b) => (Math.abs(b.rem - a.rem) > 1e-6 ? b.rem - a.rem : b.len - a.len));

  // For symmetric 4-edge shapes (square/rectangle) with 6 players, prefer opposite edges [2,1,2,1]
  if (sides === 4 && count === 6 && counts.every((c) => c === 1)) {
    const horizontalLonger = edges[0].len >= edges[1].len - 1e-6;
    counts[horizontalLonger ? 0 : 1] += 1;
    counts[horizontalLonger ? 2 : 3] += 1;
    assigned = 6;
  }

  let rIdx = 0;
  while (assigned < count && remainders.length > 0) {
    counts[remainders[rIdx % remainders.length].idx] += 1;
    assigned += 1;
    rIdx += 1;
  }

  const points: Vec[] = [];
  edges.forEach((e, idx) => {
    const k = counts[idx];
    for (let j = 0; j < k; j++) {
      const t = (j + 1) / (k + 1);
      points.push(vLerp(e.a, e.b, t));
    }
  });
  return points;
}

/**
 * Computes balanced tactical line sizes for any N >= 7 (e.g. 7 -> [3,3,1], 8 -> [3,3,2],
 * 9 -> [3,3,3], 10 -> [3,4,3], 11 -> [4,4,3]) so players spread across the whole interior
 * in realistic staggered lines instead of rigid vertical columns.
 */
function buildTacticalLineSizes(count: number): number[] {
  if (count === 7) return [3, 3, 1];
  if (count === 8) return [3, 3, 2];
  if (count === 9) return [3, 3, 3];
  if (count === 10) return [3, 4, 3];
  if (count === 11) return [4, 4, 3];
  const lines = Math.max(3, Math.ceil(count / 3));
  const base = Math.floor(count / lines);
  const rem = count % lines;
  const sizes: number[] = [];
  for (let i = 0; i < lines; i++) {
    sizes.push(base + (i < rem ? 1 : 0));
  }
  return sizes;
}

/**
 * Parametric tactical staggered distribution strictly INSIDE a rectangle with an inner
 * margin >= 8% from cones and dashed lines, working dynamically for any N >= 1:
 *  - N = 1: active central axis
 *  - N = 2: staggered diagonal (near + deep support)
 *  - N = 3: open tactical triangle
 *  - N = 4: staggered diamond (1-2-1) / open staggered 2-2
 *  - N = 5: 2-1-2 / 1-2-2 staggered with central axis
 *  - N = 6: 2-3-1 / 3-2-1 with amplitude & depth
 *  - N >= 7: staggered tactical lines (3-3-1, 3-3-2, ...) across the full interior
 */
function distributeInsideRect(
  rect: Vec[],
  count: number,
  marginFrac = 0.11,
  phaseOffset = 0
): Vec[] {
  if (count <= 0) return [];
  const xs = rect.map((p) => p.x);
  const ys = rect.map((p) => p.y);
  const x1 = Math.min(...xs);
  const x2 = Math.max(...xs);
  const y1 = Math.min(...ys);
  const y2 = Math.max(...ys);
  const w = x2 - x1;
  const h = y2 - y1;
  const m = Math.max(0.08, marginFrac);
  const ix1 = x1 + w * m;
  const ix2 = x2 - w * m;
  const iy1 = y1 + h * m;
  const iy2 = y2 - h * m;
  const iw = Math.max(1, ix2 - ix1);
  const ih = Math.max(1, iy2 - iy1);
  const alt = Math.abs(phaseOffset) % 2 === 1;
  const wideLandscape = iw > ih * 1.35;

  let uv: Array<[number, number]>;
  if (count === 1) {
    uv = alt ? [[0.54, 0.46]] : [[0.5, 0.5]];
  } else if (count === 2) {
    uv = alt
      ? [
          [0.72, 0.28],
          [0.28, 0.72],
        ]
      : [
          [0.28, 0.28],
          [0.72, 0.72],
        ];
  } else if (count === 3) {
    uv = alt
      ? [
          [0.76, 0.22],
          [0.22, 0.5],
          [0.74, 0.8],
        ]
      : [
          [0.24, 0.22],
          [0.78, 0.5],
          [0.26, 0.8],
        ];
  } else if (count === 4) {
    uv = alt
      ? [
          [0.22, 0.18],
          [0.8, 0.3],
          [0.2, 0.7],
          [0.78, 0.82],
        ]
      : [
          [0.5, 0.12],
          [0.16, 0.46],
          [0.84, 0.54],
          [0.5, 0.88],
        ];
  } else if (count === 5) {
    uv = alt
      ? [
          [0.5, 0.12],
          [0.18, 0.38],
          [0.82, 0.44],
          [0.26, 0.8],
          [0.74, 0.86],
        ]
      : [
          [0.22, 0.14],
          [0.78, 0.2],
          [0.5, 0.5],
          [0.22, 0.8],
          [0.78, 0.86],
        ];
  } else if (count === 6) {
    uv = alt
      ? [
          [0.14, 0.16],
          [0.5, 0.12],
          [0.86, 0.2],
          [0.28, 0.54],
          [0.74, 0.58],
          [0.48, 0.88],
        ]
      : [
          [0.24, 0.12],
          [0.76, 0.16],
          [0.12, 0.48],
          [0.52, 0.46],
          [0.88, 0.56],
          [0.48, 0.88],
        ];
  } else {
    const lineSizes = buildTacticalLineSizes(count);
    const numLines = lineSizes.length;
    uv = [];
    lineSizes.forEach((inLine, r) => {
      const baseV = numLines === 1 ? 0.5 : 0.08 + (r / (numLines - 1)) * 0.84;
      const lineStaggerU = (r + (alt ? 1 : 0)) % 2 === 0 ? -0.06 : 0.06;
      for (let c = 0; c < inLine; c++) {
        const baseU = inLine === 1 ? 0.5 : 0.12 + (c / (inLine - 1)) * 0.76;
        const waveV = inLine > 1 ? ((c + r) % 2 === 0 ? -0.04 : 0.04) : 0;
        const u = clampNum(baseU + (inLine === 1 ? lineStaggerU * 0.5 : lineStaggerU), 0.04, 0.96);
        const v = clampNum(baseV + waveV, 0.04, 0.96);
        uv.push([u, v]);
      }
    });
  }

  return uv.map(([u, v]) => {
    const nu = wideLandscape ? v : u;
    const nv = wideLandscape ? u : v;
    return {
      x: clampNum(ix1 + nu * iw, ix1, ix2),
      y: clampNum(iy1 + nv * ih, iy1, iy2),
    };
  });
}

function separateInsideBounds(
  points: Map<string, Vec>,
  ids: ReadonlyArray<string>,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  minDist = 5.4
): void {
  for (let iter = 0; iter < 50; iter++) {
    let moved = false;
    for (let i = 0; i < ids.length; i++) {
      const a = points.get(ids[i]);
      if (!a) continue;
      for (let j = i + 1; j < ids.length; j++) {
        const b = points.get(ids[j]);
        if (!b) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d >= minDist) continue;
        if (d < 0.01) {
          dx = 1;
          dy = 0;
          d = 1;
        }
        const push = (minDist - d) * 0.52;
        const nx = dx / d;
        const ny = dy / d;
        a.x = clampNum(a.x - nx * push, bounds.minX, bounds.maxX);
        a.y = clampNum(a.y - ny * push, bounds.minY, bounds.maxY);
        b.x = clampNum(b.x + nx * push, bounds.minX, bounds.maxX);
        b.y = clampNum(b.y + ny * push, bounds.minY, bounds.maxY);
        moved = true;
      }
    }
    if (!moved) break;
  }
}

function computeCells(
  modules: number,
  box: RondoSurface,
  mx: number,
  my: number,
  corridor: 'horizontal' | 'vertical' | null
): Cell[] {
  const boxW = box.maxX - box.minX;
  const boxH = box.maxY - box.minY;

  if (corridor && modules >= 2 && modules <= 3) {
    const bands = modules === 2 ? [0, 2] : [0, 1, 2];
    return bands.map((b) => {
      if (corridor === 'horizontal') {
        const h = boxH / 3;
        return {
          cx: box.minX + boxW / 2,
          cy: box.minY + h * (b + 0.5),
          wM: boxW * mx,
          hM: h * my,
        };
      }
      const w = boxW / 3;
      return {
        cx: box.minX + w * (b + 0.5),
        cy: box.minY + boxH / 2,
        wM: w * mx,
        hM: boxH * my,
      };
    });
  }

  const boxWm = boxW * mx;
  const boxHm = boxH * my;
  const cols = clampInt(Math.sqrt((modules * boxWm) / Math.max(1, boxHm)), 1, modules);
  const rows = Math.ceil(modules / cols);
  const cellW = boxW / cols;
  const cellH = boxH / rows;
  const cells: Cell[] = [];
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(cols, modules - r * cols);
    const offset = ((cols - inRow) * cellW) / 2;
    for (let c = 0; c < inRow; c++) {
      cells.push({
        cx: box.minX + offset + cellW * (c + 0.5),
        cy: box.minY + cellH * (r + 0.5),
        wM: cellW * mx,
        hM: cellH * my,
      });
    }
  }
  return cells;
}

function buildModuleGeometry(
  index: number,
  cell: Cell,
  spec: RondoSpec
): ModuleGeometry {
  const sides = SHAPE_SIDES[spec.shape];
  let sideM = SHAPE_DEFAULT_SIDE_M[spec.shape];
  const totalInteriorCount = spec.allInsideBox
    ? spec.outer + spec.inner + spec.insideJokers
    : spec.inner + spec.insideJokers;
  if (spec.modules === 1 && (spec.allInsideBox || spec.insideJokers > 0 || spec.inner >= 2)) {
    const spaciousTarget =
      spec.allInsideBox
        ? totalInteriorCount >= 8
          ? 16.5
          : 14
        : spec.shape === 'triangle'
          ? spec.insideJokers > 0
            ? 16
            : 13
          : spec.shape === 'circle'
            ? totalInteriorCount >= 3
              ? 7.8
              : 6.6
            : totalInteriorCount >= 3
              ? 14.5
              : spec.insideJokers > 0
                ? 13
                : 11.5;
    sideM = Math.max(sideM, spaciousTarget);
  }
  const radiusFor = (side: number) => side / (2 * Math.sin(Math.PI / sides));

  const gapFactor = spec.jokersOnEdgeMidpoints ? 0.24 : spec.jokers > 0 ? 0.42 : 0.16;
  const rMax = (Math.min(cell.wM, cell.hM) / 2) * 0.92;
  const rTotal = radiusFor(sideM) + gapFactor * sideM;
  if (rTotal > rMax) {
    sideM *= rMax / rTotal;
  }

  let vertices: Vec[];
  let radiusM: number;
  let inradiusM: number;

  if (spec.shape === 'rectangle') {
    // Enforce clear rectangular proportion (~1.6:1, always >= 1.5:1 — never a 1:1 square)
    const desiredHalfH = Math.min(cell.hM * 0.32, Math.max(4.4, sideM * 0.44));
    const maxHalfW = cell.wM * 0.43;
    const halfW = Math.min(maxHalfW, desiredHalfH * 1.6);
    const halfH = Math.min(desiredHalfH, halfW / 1.55);
    vertices = [
      { x: -halfW, y: -halfH },
      { x: halfW, y: -halfH },
      { x: halfW, y: halfH },
      { x: -halfW, y: halfH },
    ];
    radiusM = Math.hypot(halfW, halfH);
    inradiusM = Math.min(halfW, halfH);
  } else {
    radiusM = radiusFor(sideM);
    inradiusM = radiusM * Math.cos(Math.PI / sides);
    const a0 = SHAPE_START_ANGLE[spec.shape];
    vertices = Array.from({ length: sides }, (_, k) => {
      const ang = a0 + (2 * Math.PI * k) / sides;
      return { x: radiusM * Math.cos(ang), y: radiusM * Math.sin(ang) };
    });
  }

  const ringSlots = samplePerimeter(vertices, spec.outer, spec.onVertices);

  const gap = 0.42 * sideM;
  const jokerBases = Array.from({ length: spec.jokers }, (_, j) => {
    const edge = Math.floor(((j + 0.5) * sides) / spec.jokers) % sides;
    const va = vertices[edge];
    const vb = vertices[(edge + 1) % sides];
    const mid = vScale(vAdd(va, vb), 0.5);
    const normal = vUnit(mid);
    return {
      mid,
      base: vAdd(mid, vScale(normal, gap)),
      tangent: vUnit(vSub(vb, va)),
    };
  });

  const presserBases: Vec[] = Array.from({ length: spec.inner }, (_, j) => {
    if (spec.inner === 1 && spec.insideJokers === 0) return { x: 0, y: 0 };
    const ang = Math.PI / 4 + (2 * Math.PI * j) / Math.max(1, spec.inner);
    const rFrac = spec.insideJokers > 0 ? 0.54 : spec.inner >= 2 ? 0.44 : 0.34;
    return {
      x: Math.cos(ang) * inradiusM * rFrac,
      y: Math.sin(ang) * inradiusM * rFrac,
    };
  });

  return {
    index,
    center: { x: cell.cx, y: cell.cy },
    sideM,
    radiusM,
    inradiusM,
    vertices,
    ringSlots,
    jokerBases,
    presserBases,
  };
}

interface PlayerMeta {
  id: string;
  dorsal: number;
  equipo: PitchTeamId;
  customColor?: string;
  customTextColor?: string;
  sigla?: string;
}

interface ModuleState {
  geom: ModuleGeometry;
  ring: string[]; // player id per perimeter slot
  jokers: string[]; // outside neutral joker ids
  insideJokers: string[]; // interior neutral joker ids
  holder: { kind: 'ring' | 'joker' | 'inside_joker'; i: number };
}

interface Snapshot {
  players: Map<string, Vec>;
  balls: Vec[];
}

function nearestRingSlot(geom: ModuleGeometry, point: Vec): number {
  let best = 0;
  let bestDist = Infinity;
  geom.ringSlots.forEach((slot, i) => {
    const d = vLen(vSub(slot, point));
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  return best;
}

function buildPassArrowsFromSnapshots(
  snapshots: ReadonlyArray<Snapshot>,
  frameIdx: number,
  clampAbs: (p: Vec) => Vec,
  exteriorMoverIds?: ReadonlySet<string>
): PitchArrow[] {
  const cur = snapshots[frameIdx];
  const next = snapshots[frameIdx + 1];
  if (!cur || !next) return [];
  const arrows: PitchArrow[] = [];
  const count = Math.min(cur.balls.length, next.balls.length);
  const receiverIds = new Set<string>();

  for (let m = 0; m < count; m++) {
    const from = clampAbs(cur.balls[m]);
    const nextBall = clampAbs(next.balls[m]);
    let to = nextBall;
    // Identify the receiver in the NEXT frame (their unmarked receiving destination)
    let bestId: string | null = null;
    let bestDist = 2.8;
    next.players.forEach((pos, id) => {
      const d = Math.hypot(pos.x - nextBall.x, pos.y - nextBall.y);
      if (d < bestDist) {
        bestDist = d;
        bestId = id;
      }
    });
    if (bestId) {
      receiverIds.add(bestId);
      const receiverInNext = next.players.get(bestId);
      if (receiverInNext) {
        // Point pass arrow directly to the receiver's UNMARKED destination in `next`
        to = clampAbs(receiverInNext);
      }
    }
    if (Math.hypot(to.x - from.x, to.y - from.y) >= 1.5) {
      arrows.push({
        id: `ai-rondo-pass-${frameIdx}-${m}`,
        tipo: 'pase',
        x1: Number(from.x.toFixed(2)),
        y1: Number(from.y.toFixed(2)),
        x2: Number(to.x.toFixed(2)),
        y2: Number(to.y.toFixed(2)),
        color: '#ffffff',
      });
    }
  }

  // Emit dashed lateral desmarque arrows for exterior receivers who slide parallel to their cone edge
  if (exteriorMoverIds && exteriorMoverIds.size > 0) {
    let moveIdx = 0;
    receiverIds.forEach((rid) => {
      if (!exteriorMoverIds.has(rid)) return;
      const pCur = cur.players.get(rid);
      const pNext = next.players.get(rid);
      if (!pCur || !pNext) return;
      const c1 = clampAbs(pCur);
      const c2 = clampAbs(pNext);
      if (Math.hypot(c2.x - c1.x, c2.y - c1.y) >= 2.0) {
        arrows.push({
          id: `ai-rondo-desmarque-${frameIdx}-${moveIdx++}`,
          tipo: 'movimiento',
          x1: Number(c1.x.toFixed(2)),
          y1: Number(c1.y.toFixed(2)),
          x2: Number(c2.x.toFixed(2)),
          y2: Number(c2.y.toFixed(2)),
          color: '#facc15',
        });
      }
    });
  }

  return arrows;
}

function makeRectPolygon(x1: number, y1: number, x2: number, y2: number): Vec[] {
  return [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ];
}

function makeZoneFromPoints(
  id: string,
  pts: Vec[],
  color: string,
  fillOpacity = 0.08
): PitchZone {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    id,
    forma: 'polygon',
    x: Number(minX.toFixed(2)),
    y: Number(minY.toFixed(2)),
    width: Number((Math.max(...xs) - minX).toFixed(2)),
    height: Number((Math.max(...ys) - minY).toFixed(2)),
    points: pts.map((p) => ({ x: Number(p.x.toFixed(2)), y: Number(p.y.toFixed(2)) })),
    color,
    fillColor: color,
    strokeColor: color,
    fillOpacity,
    strokeStyle: 'dashed',
  };
}

function buildMetaRegistry() {
  const metas = new Map<string, PlayerMeta>();
  const orderedIds: string[] = [];
  const nextDorsal: Record<PitchTeamId, number> = {
    A: 1,
    B: 1,
    C: 1,
    D: 1,
    neutral: 1,
  };

  const register = (id: string, equipo: PitchTeamId): PlayerMeta => {
    const dorsal = Math.min(99, nextDorsal[equipo]++);
    const palette = MULTI_TEAM_PALETTE[equipo];
    const meta: PlayerMeta = {
      id,
      dorsal,
      equipo,
      ...(equipo === 'C' || equipo === 'D' || equipo === 'neutral'
        ? { customColor: palette.fill, customTextColor: palette.text }
        : {}),
      ...(equipo === 'neutral' ? { sigla: `C${dorsal}` } : {}),
    };
    metas.set(id, meta);
    orderedIds.push(id);
    return meta;
  };

  return { metas, orderedIds, register };
}

/**
 * Builds an interior NvN drill with exterior supports/comodines on the perimeter sides
 * between corner cones:
 * - Neutral orange comodines (#F97316) when no exterior colors are specified
 *   (e.g. "4vs4 por dentro y 4 comodines por fuera" -> 4 orange comodines at side midpoints).
 * - Colored/interleaved exterior supports when colors are specified
 *   (e.g. "3 rojos vs 3 azules por dentro y 6 comodines por fuera, 3 rojos y 3 azules intercalados").
 */
function buildInteriorVsWithExteriorFrames(
  spec: RondoSpec,
  options: RondoBuildOptions
): RondoBuildResult {
  const s = options.surface;
  const W = s.maxX - s.minX;
  const H = s.maxY - s.minY;
  const clampAbs = (p: Vec): Vec => ({
    x: clampNum(p.x, s.minX, s.maxX),
    y: clampNum(p.y, s.minY, s.maxY),
  });

  const padX = W * 0.14;
  let padY = H * 0.14;
  if (spec.shape === 'rectangle') {
    const rectW = W - 2 * padX;
    // Enforce clear ~1.6:1 rectangular visual proportion (VIEW_W=1000, VIEW_H=650)
    const targetNormH = Math.min(H * 0.68, (rectW * 10) / (1.58 * 6.5));
    padY = Math.max(H * 0.14, (H - targetNormH) / 2);
  }
  const rect = makeRectPolygon(s.minX + padX, s.minY + padY, s.maxX - padX, s.maxY - padY);
  const center: Vec = { x: (s.minX + s.maxX) / 2, y: (s.minY + s.maxY) / 2 };
  const innerBounds = {
    minX: rect[0].x + (rect[1].x - rect[0].x) * 0.12,
    maxX: rect[1].x - (rect[1].x - rect[0].x) * 0.12,
    minY: rect[0].y + (rect[2].y - rect[0].y) * 0.12,
    maxY: rect[2].y - (rect[2].y - rect[0].y) * 0.12,
  };

  const { metas, orderedIds, register } = buildMetaRegistry();
  const interiorList =
    spec.interiorTeams.length >= 2
      ? spec.interiorTeams
      : [
          { team: 'A' as const, count: 4 },
          { team: 'B' as const, count: 4 },
        ];

  const interiorIdsByTeam: Array<{ team: 'A' | 'B' | 'C' | 'D'; ids: string[] }> =
    interiorList.map((entry) => {
      const ids = Array.from({ length: entry.count }, (_, i) => {
        const id = `${entry.team}-in-${i + 1}`;
        register(id, entry.team);
        return id;
      });
      return { team: entry.team, ids };
    });

  // Exterior players: either colored/interleaved supports OR neutral orange comodines
  const exteriorEntries: Array<{ id: string; team: PitchTeamId }> = [];
  if (spec.exteriorColoredSequence.length > 0) {
    spec.exteriorColoredSequence.forEach((team, idx) => {
      const id = `${team}-ext-${idx + 1}`;
      register(id, team);
      exteriorEntries.push({ id, team });
    });
  } else {
    const neutralCount = Math.max(1, spec.jokers);
    for (let j = 0; j < neutralCount; j++) {
      const id = `N-ext-${j + 1}`;
      register(id, 'neutral');
      exteriorEntries.push({ id, team: 'neutral' });
    }
  }

  const exteriorSlots =
    !spec.onVertices && (spec.jokersOnEdgeMidpoints || spec.hasExplicitExterior)
      ? computeExteriorEdgeMidpointSlots(rect, exteriorEntries.length, options.surface)
      : samplePerimeter(rect, exteriorEntries.length, spec.onVertices);
  const primaryInTeam = interiorIdsByTeam[0];
  const secondaryInTeam = interiorIdsByTeam[1];

  // Staggered interior positions strictly inside the rectangle (>= 12% margin)
  const primaryInBases = distributeInsideRect(rect, primaryInTeam.ids.length, 0.18, 0);
  const secondaryInBases = distributeInsideRect(rect, secondaryInTeam.ids.length, 0.22, 1);

  // Build realistic passing sequence between primary interior team and compatible exterior supports
  const compatibleExtIndices = exteriorEntries
    .map((e, idx) => ({ e, idx }))
    .filter(({ e }) => e.team === 'neutral' || e.team === primaryInTeam.team)
    .map(({ idx }) => idx);

  const holderIds: string[] = [];
  const frameCount = 6;
  for (let k = 0; k < frameCount; k++) {
    if (k % 2 === 1 && compatibleExtIndices.length > 0) {
      const extIdx = compatibleExtIndices[Math.floor(k / 2) % compatibleExtIndices.length];
      holderIds.push(exteriorEntries[extIdx].id);
    } else {
      holderIds.push(primaryInTeam.ids[Math.floor(k / 2) % primaryInTeam.ids.length]);
    }
  }

  const equipment: PitchEquipment[] = rect.map((pt, v) => ({
    id: `ai-rondo-cone-0-${v}`,
    tipo: 'cono',
    x: Number(pt.x.toFixed(2)),
    y: Number(pt.y.toFixed(2)),
    color: '#f97316',
    rotation: 0,
    scale: 0.85,
  }));

  const allInteriorIds = interiorIdsByTeam.flatMap((g) => g.ids);
  const exteriorIdSet = new Set(exteriorEntries.map((e) => e.id));
  const exteriorEdgeIndices = exteriorEntries.map((_, idx) => {
    const slot = exteriorSlots[idx];
    return slot ? findNearestPolygonEdge(slot, rect)?.edgeIndex ?? idx % rect.length : idx % rect.length;
  });

  const snapshots: Snapshot[] = [];
  let prevPlayersMap: Map<string, Vec> | null = null;
  let prevHolderId: string | null = null;

  for (let k = 0; k < frameCount; k++) {
    const plannedHolderId = holderIds[k];
    const players = new Map<string, Vec>();

    // Start exterior players from their previous frame position (or initial slot on k=0)
    exteriorEntries.forEach((entry, idx) => {
      const prevPos = prevPlayersMap?.get(entry.id);
      players.set(entry.id, clampAbs(prevPos ?? exteriorSlots[idx]));
    });

    primaryInTeam.ids.forEach((id, i) => {
      const base = primaryInBases[i] ?? center;
      const shiftX = (k % 2 === 0 ? -1.4 : 1.4) * (i % 2 === 0 ? 1 : -1);
      const shiftY = (k % 3 === 1 ? 1.4 : -1.0) * (i % 2 === 0 ? -1 : 1);
      players.set(id, {
        x: clampNum(base.x + shiftX, innerBounds.minX, innerBounds.maxX),
        y: clampNum(base.y + shiftY, innerBounds.minY, innerBounds.maxY),
      });
    });

    const prelimHolderPos = players.get(plannedHolderId) ?? center;
    secondaryInTeam.ids.forEach((id, i) => {
      const base = secondaryInBases[i] ?? center;
      const shifted = vLerp(base, prelimHolderPos, i === 0 ? 0.35 : 0.18);
      players.set(id, {
        x: clampNum(shifted.x, innerBounds.minX, innerBounds.maxX),
        y: clampNum(shifted.y, innerBounds.minY, innerBounds.maxY),
      });
    });

    separateInsideBounds(players, allInteriorIds, innerBounds, 5.8);

    const defenders: Vec[] = secondaryInTeam.ids
      .map((id) => players.get(id))
      .filter((p): p is Vec => Boolean(p));

    let activeHolderId = plannedHolderId;

    // On k >= 1: ensure passer -> receiver line NEVER crosses directly over a defender's body
    // and ALL exterior supports (regular & comodines) slide parallel between their side's cones!
    if (k >= 1 && prevPlayersMap && prevHolderId) {
      const passerPos = prevPlayersMap.get(prevHolderId) ?? center;
      const isPlannedExterior = exteriorIdSet.has(plannedHolderId);

      if (isPlannedExterior) {
        const extIdx = exteriorEntries.findIndex((e) => e.id === plannedHolderId);
        const curExtPos = players.get(plannedHolderId) ?? exteriorSlots[Math.max(0, extIdx)];
        const others: Vec[] = [];
        players.forEach((pt, pid) => {
          if (pid !== plannedHolderId) others.push(pt);
        });
        const slide = computeParallelExteriorSlide(
          curExtPos,
          passerPos,
          defenders,
          rect,
          options.surface,
          {
            equipment,
            otherPlayers: others,
            edgeIndexOverride: exteriorEdgeIndices[Math.max(0, extIdx)],
            encourageActiveSupport: true,
            preferSign: k % 2 === 0 ? 1 : -1,
          }
        );
        players.set(plannedHolderId, clampAbs(slide.pt));
      } else {
        // Interior receiver: if a defender blocks the straight pass, try connecting with a clean exterior support
        const targetPos = players.get(plannedHolderId) ?? center;
        const evalInt = evaluatePassLineAgainstDefenders(passerPos, targetPos, defenders);
        if (evalInt.blocked && compatibleExtIndices.length > 0) {
          for (const extIdx of compatibleExtIndices) {
            const extId = exteriorEntries[extIdx].id;
            if (extId === prevHolderId) continue;
            const curExtPos = players.get(extId) ?? exteriorSlots[extIdx];
            const others: Vec[] = [];
            players.forEach((pt, pid) => {
              if (pid !== extId) others.push(pt);
            });
            const slide = computeParallelExteriorSlide(
              curExtPos,
              passerPos,
              defenders,
              rect,
              options.surface,
              {
                equipment,
                otherPlayers: others,
                edgeIndexOverride: exteriorEdgeIndices[extIdx],
                encourageActiveSupport: true,
              }
            );
            if (slide.cleanLine) {
              players.set(extId, clampAbs(slide.pt));
              activeHolderId = extId;
              break;
            }
          }
        }
      }

      // Non-receiving exterior supports also slide realistically parallel along their cone edge
      const activeBallRef = players.get(activeHolderId) ?? center;
      exteriorEntries.forEach((entry, idx) => {
        if (entry.id === activeHolderId || entry.id === prevHolderId) return;
        const curPos = players.get(entry.id) ?? exteriorSlots[idx];
        const others: Vec[] = [];
        players.forEach((pt, pid) => {
          if (pid !== entry.id) others.push(pt);
        });
        const slide = computeParallelExteriorSlide(
          curPos,
          activeBallRef,
          defenders,
          rect,
          options.surface,
          {
            equipment,
            otherPlayers: others,
            edgeIndexOverride: exteriorEdgeIndices[idx],
            encourageActiveSupport: true,
            preferSign: (k + idx) % 2 === 0 ? 1 : -1,
          }
        );
        players.set(entry.id, clampAbs(slide.pt));
      });
    }

    const realBallPos = players.get(activeHolderId) ?? center;
    snapshots.push({ players, balls: [{ ...realBallPos }] });
    prevPlayersMap = players;
    prevHolderId = activeHolderId;
  }

  const frames: AnimationFrame[] = snapshots.map((snap, k) => {
    const jugadores: PitchPlayer[] = orderedIds.map((id) => {
      const meta = metas.get(id) as PlayerMeta;
      const pos = clampAbs(snap.players.get(id) ?? center);
      return {
        id,
        dorsal: meta.dorsal,
        nombre: formatTeamPlayerName(meta.equipo, meta.dorsal),
        equipo: meta.equipo,
        ...(meta.customColor ? { customColor: meta.customColor } : {}),
        ...(meta.customTextColor ? { customTextColor: meta.customTextColor } : {}),
        ...(meta.sigla ? { sigla: meta.sigla } : {}),
        x: Number(pos.x.toFixed(2)),
        y: Number(pos.y.toFixed(2)),
      };
    });
    const pelotas: PitchBall[] = snap.balls.map((b, m) => ({
      id: `ai-ball-${m}`,
      x: Number(clampAbs(b).x.toFixed(2)),
      y: Number(clampAbs(b).y.toFixed(2)),
    }));
    return {
      id: `ai-frame-${k}`,
      paso: k + 1,
      jugadores,
      pelotas,
      flechas: buildPassArrowsFromSnapshots(snapshots, k, clampAbs, exteriorIdSet),
      zonas: [makeZoneFromPoints(`ai-rondo-zone-${k}-0`, rect, '#facc15', 0.08)],
      textos: [],
    };
  });

  const summary =
    `${primaryInTeam.ids.length}v${secondaryInTeam.ids.length} por dentro + ` +
    `${exteriorEntries.length} ${
      spec.exteriorColoredSequence.length > 0 ? 'apoyos exteriores' : 'comodines neutros'
    } por fuera`;
  return applyRondoSpecRefinements({ frames, equipment, summary }, spec, options);
}

/**
 * Builds a 3-rectangle multizone exercise (2 lateral rectangles separated by a central
 * vertical corridor). Without explicit exterior supports, ALL players are positioned
 * strictly INSIDE their rectangle (>= 7% margin from dashed borders & cones), staggered
 * in amplitude and depth, with exact per-team counts (never extra #7..#12 dorsals).
 */
function buildThreeRectanglesCorridorFrames(
  spec: RondoSpec,
  options: RondoBuildOptions
): RondoBuildResult {
  const s = options.surface;
  const clampAbs = (p: Vec): Vec => ({
    x: clampNum(p.x, s.minX, s.maxX),
    y: clampNum(p.y, s.minY, s.maxY),
  });

  // Exact protected 3-rectangle coordinates (never auto-mirrored horizontally):
  // Zona Izquierda: X = 12..34, Y = 20..82 | Pasillo Central: X = 39..55, Y = 20..82 | Zona Derecha: X = 60..82, Y = 20..82
  const topY = 20;
  const botY = 82;
  const leftRect = makeRectPolygon(12, topY, 34, botY);
  const midRect = makeRectPolygon(39, topY, 55, botY);
  const rightRect = makeRectPolygon(60, topY, 82, botY);
  const allRects = [leftRect, midRect, rightRect];

  const makeInnerBounds = (rect: Vec[]) => {
    const w = rect[1].x - rect[0].x;
    const h = rect[2].y - rect[0].y;
    const padX = Math.max(1.2, w * 0.08); // >= 4% inner margin from dashed borders
    const padY = Math.max(2.6, h * 0.06);
    return {
      minX: rect[0].x + padX,
      maxX: rect[1].x - padX,
      minY: rect[0].y + padY,
      maxY: rect[2].y - padY,
    };
  };
  const leftInnerBounds = makeInnerBounds(leftRect);
  const midInnerBounds = makeInnerBounds(midRect);
  const rightInnerBounds = makeInnerBounds(rightRect);
  const leftCenter: Vec = { x: 23, y: 51 };
  const midCenterX = 47;
  const rightCenter: Vec = { x: 71, y: 51 };

  const buildThreeRectEquipment = (): PitchEquipment[] => {
    const eq: PitchEquipment[] = [];
    // Strictly 4 cones at each rectangle's 4 vertices = 12 cones total
    allRects.forEach((rect, rIdx) => {
      rect.forEach((pt, vIdx) => {
        eq.push({
          id: `ai-rondo-cone-${rIdx}-${vIdx}`,
          tipo: 'cono',
          x: Number(pt.x.toFixed(2)),
          y: Number(pt.y.toFixed(2)),
          color: rIdx === 1 ? '#facc15' : '#f97316',
          rotation: 0,
          scale: 0.8,
        });
      });
    });
    if (spec.threeRectSpec?.withTwoEndGoals) {
      eq.push(
        {
          id: 'ai-3rect-goal-left',
          tipo: 'arco',
          x: 7,
          y: 51,
          color: '#ffffff',
          rotation: 270, // Facing right into the pitch
          scale: 0.9,
        },
        {
          id: 'ai-3rect-goal-right',
          tipo: 'arco',
          x: 89,
          y: 51,
          color: '#ffffff',
          rotation: 90, // Facing left into the pitch
          scale: 0.9,
        }
      );
    }
    return eq;
  };

  const zoneColors = ['#38bdf8', '#facc15', '#38bdf8'];
  const zoneLabels = ['Zona Izquierda', 'Pasillo Central', 'Zona Derecha'];

  // EXPLICIT LATERALITY BRANCH: when the prompt explicitly assigns color subgroups to
  // Zona Izquierda, Pasillo Central, and/or Zona Derecha, honor those exact assignments with zero mirroring!
  const explicitSpec = spec.threeRectSpec;
  const hasExplicitZoneGroups = Boolean(
    explicitSpec &&
      (explicitSpec.leftGroups.length > 0 ||
        explicitSpec.rightGroups.length > 0 ||
        explicitSpec.corridorGroups.length > 0)
  );

  if (hasExplicitZoneGroups && explicitSpec) {
    const { metas, orderedIds, register } = buildMetaRegistry();

    const registerZoneGroups = (
      groups: ReadonlyArray<ThreeRectGroupEntry>,
      zoneTag: string
    ): Array<{ team: 'A' | 'B' | 'C' | 'D'; ids: string[] }> =>
      groups.map((g, gIdx) => {
        const ids = Array.from({ length: g.count }, (_, i) => {
          const id = `${g.team}-${zoneTag}-${gIdx}-${i + 1}`;
          register(id, g.team);
          return id;
        });
        return { team: g.team, ids };
      });

    const leftEntries = registerZoneGroups(explicitSpec.leftGroups, 'izq');
    const corridorEntries = registerZoneGroups(explicitSpec.corridorGroups, 'pas');
    const rightEntries = registerZoneGroups(explicitSpec.rightGroups, 'der');

    const jokerIds = Array.from({ length: spec.jokers }, (_, j) => {
      const id = `N-com-${j + 1}`;
      register(id, 'neutral');
      return id;
    });

    const placeZonePlayers = (
      entries: ReadonlyArray<{ team: 'A' | 'B' | 'C' | 'D'; ids: string[] }>,
      rect: Vec[],
      bounds: { minX: number; maxX: number; minY: number; maxY: number },
      isCorridor: boolean
    ): Map<string, Vec> => {
      const map = new Map<string, Vec>();
      if (isCorridor) {
        const allIds = entries.flatMap((e) => e.ids);
        const span = bounds.maxY - bounds.minY;
        allIds.forEach((id, idx) => {
          const t = allIds.length <= 1 ? 0.5 : (idx + 1) / (allIds.length + 1);
          map.set(id, {
            x: midCenterX,
            y: clampNum(bounds.minY + span * t, bounds.minY, bounds.maxY),
          });
        });
        return map;
      }

      entries.forEach((entry, eIdx) => {
        const slots = distributeInsideRect(rect, entry.ids.length, 0.12 + eIdx * 0.04, eIdx);
        entry.ids.forEach((id, i) => {
          const sl = slots[i] ?? { x: (bounds.minX + bounds.maxX) / 2, y: 51 };
          map.set(id, {
            x: clampNum(sl.x, bounds.minX, bounds.maxX),
            y: clampNum(sl.y, bounds.minY, bounds.maxY),
          });
        });
      });
      const allIds = entries.flatMap((e) => e.ids);
      if (allIds.length > 1) {
        separateInsideBounds(map, allIds, bounds, 4.6);
      }
      return map;
    };

    const baseLeftPos = placeZonePlayers(leftEntries, leftRect, leftInnerBounds, false);
    const baseCorrPos = placeZonePlayers(corridorEntries, midRect, midInnerBounds, true);
    const baseRightPos = placeZonePlayers(rightEntries, rightRect, rightInnerBounds, false);

    // Determine exact Paso 1 ball holder strictly from explicitSpec.initialBallTeam
    const pickHolderChain = (): string[] => {
      const initTeam = explicitSpec.initialBallTeam;
      const rightTeamIds = initTeam
        ? rightEntries.find((e) => e.team === initTeam)?.ids ?? []
        : [];
      const leftTeamIds = initTeam
        ? leftEntries.find((e) => e.team === initTeam)?.ids ?? []
        : [];
      const corrTeamIds = initTeam
        ? corridorEntries.find((e) => e.team === initTeam)?.ids ?? []
        : [];

      const primaryIds =
        rightTeamIds.length > 0
          ? rightTeamIds
          : leftTeamIds.length > 0
            ? leftTeamIds
            : corrTeamIds.length > 0
              ? corrTeamIds
              : rightEntries[0]?.ids.length
                ? rightEntries[0].ids
                : leftEntries[0]?.ids.length
                  ? leftEntries[0].ids
                  : orderedIds;

      const secondaryIds =
        primaryIds === rightTeamIds || primaryIds === rightEntries[0]?.ids
          ? leftEntries[0]?.ids ?? primaryIds
          : rightEntries[0]?.ids ?? primaryIds;

      return [
        primaryIds[0],
        primaryIds[1 % primaryIds.length],
        primaryIds[Math.min(primaryIds.length - 1, 2)],
        secondaryIds[0],
        secondaryIds[1 % secondaryIds.length],
        secondaryIds[Math.min(secondaryIds.length - 1, 2)],
      ].filter((id): id is string => Boolean(id));
    };

    const holderChain = pickHolderChain();
    const snapshots: Snapshot[] = holderChain.map((holderId, k) => {
      const players = new Map<string, Vec>();
      baseLeftPos.forEach((pos, id) => {
        const shift = k === 0 ? 0 : id === holderId ? 1.0 : (k % 2 === 0 ? -0.8 : 0.8);
        players.set(id, {
          x: clampNum(pos.x + shift, leftInnerBounds.minX, leftInnerBounds.maxX),
          y: clampNum(pos.y, leftInnerBounds.minY, leftInnerBounds.maxY),
        });
      });
      baseRightPos.forEach((pos, id) => {
        const shift = k === 0 ? 0 : id === holderId ? -1.0 : (k % 2 === 0 ? 0.8 : -0.8);
        players.set(id, {
          x: clampNum(pos.x + shift, rightInnerBounds.minX, rightInnerBounds.maxX),
          y: clampNum(pos.y, rightInnerBounds.minY, rightInnerBounds.maxY),
        });
      });
      const ballPos = players.get(holderId) ?? baseCorrPos.get(holderId) ?? leftCenter;
      const corrShiftY = k === 0 ? 0 : clampNum((ballPos.y - 51) * 0.2, -4, 4);
      baseCorrPos.forEach((pos, id) => {
        players.set(id, {
          x: midCenterX,
          y: clampNum(pos.y + corrShiftY, midInnerBounds.minY, midInnerBounds.maxY),
        });
      });
      jokerIds.forEach((id, j) => {
        const isTop = j % 2 === 0;
        players.set(id, clampAbs({ x: midCenterX, y: isTop ? 15 : 87 }));
      });
      const finalBallPos = players.get(holderId) ?? leftCenter;
      return { players, balls: [{ ...finalBallPos }] };
    });

    const frames: AnimationFrame[] = snapshots.map((snap, k) => ({
      id: `ai-frame-${k}`,
      paso: k + 1,
      jugadores: orderedIds.map((id) => {
        const meta = metas.get(id) as PlayerMeta;
        const pos = clampAbs(snap.players.get(id) ?? { x: 50, y: 50 });
        return {
          id,
          dorsal: meta.dorsal,
          nombre: formatTeamPlayerName(meta.equipo, meta.dorsal),
          equipo: meta.equipo,
          ...(meta.customColor ? { customColor: meta.customColor } : {}),
          ...(meta.customTextColor ? { customTextColor: meta.customTextColor } : {}),
          ...(meta.sigla ? { sigla: meta.sigla } : {}),
          x: Number(pos.x.toFixed(2)),
          y: Number(pos.y.toFixed(2)),
        };
      }),
      pelotas: snap.balls.map((b, m) => ({
        id: `ai-ball-${m}`,
        x: Number(clampAbs(b).x.toFixed(2)),
        y: Number(clampAbs(b).y.toFixed(2)),
      })),
      flechas: buildPassArrowsFromSnapshots(snapshots, k, clampAbs),
      zonas: allRects.map((rect, rIdx) =>
        makeZoneFromPoints(`ai-mz-zone-${k}-${rIdx}`, rect, zoneColors[rIdx], rIdx === 1 ? 0.12 : 0.07)
      ),
      textos: allRects.map((rect, rIdx) => ({
        id: `ai-mz-label-${k}-${rIdx}`,
        text: zoneLabels[rIdx],
        x: Number(((rect[0].x + rect[1].x) / 2).toFixed(2)),
        y: Number(Math.max(s.minY + 1.5, topY - 2.5).toFixed(2)),
        color: '#fde68a',
        fontSize: 11,
      })),
    }));

    return applyRondoSpecRefinements(
      {
        frames,
        equipment: buildThreeRectEquipment(),
        summary: `3 rectángulos con pasillo central (lateralidad estricta)`,
      },
      spec,
      options
    );
  }

  const teams = spec.teamOrder.length >= 3 ? spec.teamOrder : (['A', 'B', 'C'] as const);
  const splitTeam =
    teams.find((t) => {
      const sp = spec.colorSplits[t];
      return sp && (sp.pressing > 0 || sp.corridor > 0);
    }) ?? teams[1];

  const otherTeams = teams.filter((t) => t !== splitTeam);
  const leftTeam = otherTeams[0] ?? 'A';
  const rightTeam = otherTeams[1] ?? 'C';
  const fourthTeam = otherTeams[2] ?? null;

  const basePerTeam = spec.playersPerTeam ?? 6;
  const resolveTeamTotal = (t: 'A' | 'B' | 'C' | 'D'): number => {
    const sp = spec.colorSplits[t];
    if (sp && sp.total > 0) {
      return Math.max(sp.total, spec.playersPerTeam ?? sp.total);
    }
    return basePerTeam;
  };

  const countLeft = resolveTeamTotal(leftTeam);
  const countRight = resolveTeamTotal(rightTeam);
  const countSplit = resolveTeamTotal(splitTeam);
  const splitInfo = spec.colorSplits[splitTeam];
  const pressCount =
    splitInfo && splitInfo.pressing > 0
      ? Math.min(countSplit, splitInfo.pressing)
      : Math.max(1, Math.floor(countSplit / 2));
  const corridorCount = Math.max(0, countSplit - pressCount);

  const { metas, orderedIds, register } = buildMetaRegistry();

  const leftIds = Array.from({ length: countLeft }, (_, i) => {
    const id = `${leftTeam}-z1-${i + 1}`;
    register(id, leftTeam);
    return id;
  });
  const pressIds = Array.from({ length: pressCount }, (_, i) => {
    const id = `${splitTeam}-press-${i + 1}`;
    register(id, splitTeam);
    return id;
  });
  const corridorIds = Array.from({ length: corridorCount }, (_, i) => {
    const id = `${splitTeam}-corr-${i + 1}`;
    register(id, splitTeam);
    return id;
  });
  const rightIds = Array.from({ length: countRight }, (_, i) => {
    const id = `${rightTeam}-z3-${i + 1}`;
    register(id, rightTeam);
    return id;
  });
  const fourthIds = fourthTeam
    ? Array.from({ length: resolveTeamTotal(fourthTeam) }, (_, i) => {
        const id = `${fourthTeam}-z4-${i + 1}`;
        register(id, fourthTeam);
        return id;
      })
    : [];
  const jokerIds = Array.from({ length: spec.jokers }, (_, j) => {
    const id = `N-com-${j + 1}`;
    register(id, 'neutral');
    return id;
  });

  // Case B (default for 3 rectangles): ALL players strictly INSIDE each rectangle (>= 12% margin)
  // Case A (explicit "por fuera"): perimeter between vertices
  const leftSlots = spec.hasExplicitExterior
    ? samplePerimeter(leftRect, countLeft, spec.onVertices)
    : distributeInsideRect(leftRect, countLeft, 0.14, 0);
  const rightSlots = spec.hasExplicitExterior
    ? samplePerimeter(rightRect, countRight, spec.onVertices)
    : distributeInsideRect(rightRect, countRight, 0.14, 0);
  const fourthSlots = fourthTeam
    ? distributeInsideRect(midRect, fourthIds.length, 0.14, 1)
    : [];

  // Central corridor: vertical interception line on x = midCenterX (equidistant in height y),
  // while lateral rectangles keep their tactical staggered possession & pressing structures.
  const corridorLineY = (idx: number, total: number, shiftY: number): number => {
    const span = midInnerBounds.maxY - midInnerBounds.minY;
    const t = total <= 1 ? 0.5 : (idx + 1) / (total + 1);
    return clampNum(
      midInnerBounds.minY + span * t + shiftY,
      midInnerBounds.minY,
      midInnerBounds.maxY
    );
  };
  const leftPressBases = distributeInsideRect(leftRect, pressIds.length, 0.18, 1);
  const rightPressBases = distributeInsideRect(
    rightRect,
    corridorIds.length > 0 ? corridorIds.length : pressIds.length,
    0.18,
    1
  );

  const pressTowardBall = (
    base: Vec,
    idx: number,
    ball: Vec,
    bounds: { minX: number; maxX: number; minY: number; maxY: number }
  ): Vec => {
    const p = vLerp(base, ball, idx === 0 ? 0.36 : 0.18);
    return {
      x: clampNum(p.x, bounds.minX, bounds.maxX),
      y: clampNum(p.y, bounds.minY, bounds.maxY),
    };
  };

  const startOnRight = explicitSpec?.initialBallTeam === rightTeam;
  const holderSeq: Array<{ zone: 'left' | 'right'; idx: number }> = startOnRight
    ? [
        { zone: 'right', idx: 0 },
        { zone: 'right', idx: 1 % countRight },
        { zone: 'right', idx: Math.min(countRight - 1, 2) },
        { zone: 'left', idx: 0 },
        { zone: 'left', idx: 1 % countLeft },
        { zone: 'left', idx: Math.min(countLeft - 1, 2) },
      ]
    : [
        { zone: 'left', idx: 0 },
        { zone: 'left', idx: 1 % countLeft },
        { zone: 'left', idx: Math.min(countLeft - 1, 2) },
        { zone: 'right', idx: 0 },
        { zone: 'right', idx: 1 % countRight },
        { zone: 'right', idx: Math.min(countRight - 1, 2) },
      ];

  const snapshots: Snapshot[] = holderSeq.map((step, k) => {
    const players = new Map<string, Vec>();
    const activeLeft = step.zone === 'left';

    leftIds.forEach((id, i) => {
      const base = leftSlots[i];
      if (spec.hasExplicitExterior) {
        players.set(id, clampAbs(base));
      } else {
        const nudge = activeLeft && i === (step.idx + 1) % countLeft ? 1.2 : 0;
        players.set(id, {
          x: clampNum(
            base.x + (base.x < leftCenter.x ? nudge : -nudge),
            leftInnerBounds.minX,
            leftInnerBounds.maxX
          ),
          y: clampNum(base.y, leftInnerBounds.minY, leftInnerBounds.maxY),
        });
      }
    });

    rightIds.forEach((id, i) => {
      const base = rightSlots[i];
      if (spec.hasExplicitExterior) {
        players.set(id, clampAbs(base));
      } else {
        const nudge = !activeLeft && i === (step.idx + 1) % countRight ? 1.2 : 0;
        players.set(id, {
          x: clampNum(
            base.x + (base.x < rightCenter.x ? nudge : -nudge),
            rightInnerBounds.minX,
            rightInnerBounds.maxX
          ),
          y: clampNum(base.y, rightInnerBounds.minY, rightInnerBounds.maxY),
        });
      }
    });

    const holderId = activeLeft ? leftIds[step.idx] : rightIds[step.idx];
    const prelimBall = players.get(holderId) ?? leftCenter;
    const shiftY = clampNum((prelimBall.y - (topY + botY) / 2) * 0.2, -5, 5);

    if (k < 3 || corridorIds.length === 0) {
      const targetBounds = activeLeft ? leftInnerBounds : rightInnerBounds;
      const targetBases = activeLeft ? leftPressBases : rightPressBases;
      pressIds.forEach((id, i) => {
        const base = targetBases[i] ?? (activeLeft ? leftCenter : rightCenter);
        players.set(id, pressTowardBall(base, i, prelimBall, targetBounds));
      });
      corridorIds.forEach((id, i) => {
        players.set(
          id,
          clampAbs({ x: midCenterX, y: corridorLineY(i, corridorIds.length, shiftY) })
        );
      });
      if (!spec.hasExplicitExterior) {
        separateInsideBounds(
          players,
          activeLeft ? [...leftIds, ...pressIds] : [...rightIds, ...pressIds],
          targetBounds,
          4.8
        );
      }
    } else {
      const targetBounds = activeLeft ? leftInnerBounds : rightInnerBounds;
      const targetBases = activeLeft ? leftPressBases : rightPressBases;
      corridorIds.forEach((id, i) => {
        const base = targetBases[i] ?? (activeLeft ? leftCenter : rightCenter);
        players.set(id, pressTowardBall(base, i, prelimBall, targetBounds));
      });
      pressIds.forEach((id, i) => {
        players.set(
          id,
          clampAbs({ x: midCenterX, y: corridorLineY(i, pressIds.length, shiftY) })
        );
      });
      if (!spec.hasExplicitExterior) {
        separateInsideBounds(
          players,
          activeLeft ? [...leftIds, ...corridorIds] : [...rightIds, ...corridorIds],
          targetBounds,
          4.8
        );
      }
    }

    fourthIds.forEach((id, i) => {
      players.set(id, clampAbs(fourthSlots[i]));
    });

    jokerIds.forEach((id, j) => {
      if (spec.hasExplicitExterior) {
        const isTop = j % 2 === 0;
        const lateralX = clampNum(
          midCenterX + (prelimBall.x - midCenterX) * 0.45,
          s.minX + 6,
          s.maxX - 6
        );
        const y = isTop ? Math.max(s.minY + 1, topY - 4.5) : Math.min(s.maxY - 1, botY + 4.5);
        players.set(id, clampAbs({ x: lateralX, y }));
      } else {
        players.set(
          id,
          clampAbs({ x: midCenterX, y: corridorLineY(j, jokerIds.length, -shiftY) })
        );
      }
    });

    const realBallPos = players.get(holderId) ?? leftCenter;
    return { players, balls: [{ ...realBallPos }] };
  });

  const equipment = buildThreeRectEquipment();

  const frames: AnimationFrame[] = snapshots.map((snap, k) => {
    const jugadores: PitchPlayer[] = orderedIds.map((id) => {
      const meta = metas.get(id) as PlayerMeta;
      const pos = clampAbs(snap.players.get(id) ?? { x: 50, y: 50 });
      return {
        id,
        dorsal: meta.dorsal,
        nombre: formatTeamPlayerName(meta.equipo, meta.dorsal),
        equipo: meta.equipo,
        ...(meta.customColor ? { customColor: meta.customColor } : {}),
        ...(meta.customTextColor ? { customTextColor: meta.customTextColor } : {}),
        ...(meta.sigla ? { sigla: meta.sigla } : {}),
        x: Number(pos.x.toFixed(2)),
        y: Number(pos.y.toFixed(2)),
      };
    });
    const pelotas: PitchBall[] = snap.balls.map((b, m) => ({
      id: `ai-ball-${m}`,
      x: Number(clampAbs(b).x.toFixed(2)),
      y: Number(clampAbs(b).y.toFixed(2)),
    }));
    const zonas: PitchZone[] = allRects.map((rect, rIdx) =>
      makeZoneFromPoints(`ai-mz-zone-${k}-${rIdx}`, rect, zoneColors[rIdx], rIdx === 1 ? 0.12 : 0.07)
    );
    const textos: PitchTextAnnotation[] = allRects.map((rect, rIdx) => ({
      id: `ai-mz-label-${k}-${rIdx}`,
      text: zoneLabels[rIdx],
      x: Number(((rect[0].x + rect[1].x) / 2).toFixed(2)),
      y: Number(Math.max(s.minY + 1.5, topY - 2.5).toFixed(2)),
      color: '#fde68a',
      fontSize: 11,
    }));
    return {
      id: `ai-frame-${k}`,
      paso: k + 1,
      jugadores,
      pelotas,
      flechas: buildPassArrowsFromSnapshots(snapshots, k, clampAbs),
      zonas,
      textos,
    };
  });

  const summary = `3 rectángulos con pasillo vertical central (${teams.length} equipos${
    spec.jokers > 0 ? ` + ${spec.jokers} comodines` : ''
  })`;
  return applyRondoSpecRefinements({ frames, equipment, summary }, spec, options);
}

/**
 * Builds a 3- or 4-team reduced-space possession exercise with optional neutral orange jokers.
 * - Without explicit "por fuera", ALL team players stay strictly INSIDE the rectangle
 *   (>= 7% inner margin from borders & cones), staggered in amplitude and depth.
 * - With explicit "por fuera", perimeter supports/comodines sit between vertices.
 */
function buildMultiTeamReducedFrames(
  spec: RondoSpec,
  options: RondoBuildOptions
): RondoBuildResult {
  const s = options.surface;
  const W = s.maxX - s.minX;
  const H = s.maxY - s.minY;
  const clampAbs = (p: Vec): Vec => ({
    x: clampNum(p.x, s.minX, s.maxX),
    y: clampNum(p.y, s.minY, s.maxY),
  });

  const padX = spec.hasExplicitExterior ? W * 0.14 : W * 0.08;
  let padY = spec.hasExplicitExterior ? H * 0.14 : H * 0.08;
  if (spec.shape === 'rectangle') {
    const rectW = W - 2 * padX;
    const targetNormH = Math.min(H * 0.7, (rectW * 10) / (1.58 * 6.5));
    padY = Math.max(padY, (H - targetNormH) / 2);
  }
  const rect = makeRectPolygon(s.minX + padX, s.minY + padY, s.maxX - padX, s.maxY - padY);
  const center: Vec = { x: (s.minX + s.maxX) / 2, y: (s.minY + s.maxY) / 2 };
  const innerBounds = {
    minX: rect[0].x + (rect[1].x - rect[0].x) * 0.1,
    maxX: rect[1].x - (rect[1].x - rect[0].x) * 0.1,
    minY: rect[0].y + (rect[2].y - rect[0].y) * 0.1,
    maxY: rect[2].y - (rect[2].y - rect[0].y) * 0.1,
  };

  const teams = spec.teamOrder;
  const baseCount = spec.playersPerTeam ?? 4;
  const { metas, orderedIds, register } = buildMetaRegistry();

  const pressingTeam = teams.length >= 2 ? teams[1] : null;
  const possessionTeams = pressingTeam ? teams.filter((t) => t !== pressingTeam) : teams;

  const possessionIds: string[] = [];
  for (const t of possessionTeams) {
    const count = spec.colorSplits[t]?.total ?? baseCount;
    for (let i = 0; i < count; i++) {
      const id = `${t}-red-${i + 1}`;
      register(id, t);
      possessionIds.push(id);
    }
  }

  const pressCount = pressingTeam ? (spec.colorSplits[pressingTeam]?.total ?? baseCount) : 0;
  const pressIds = pressingTeam
    ? Array.from({ length: pressCount }, (_, i) => {
        const id = `${pressingTeam}-press-${i + 1}`;
        register(id, pressingTeam);
        return id;
      })
    : [];

  const jokerIds = Array.from({ length: spec.jokers }, (_, j) => {
    const id = `N-com-${j + 1}`;
    register(id, 'neutral');
    return id;
  });

  const possessionSlots = spec.hasExplicitExterior
    ? samplePerimeter(rect, possessionIds.length, spec.onVertices)
    : distributeInsideRect(rect, possessionIds.length, 0.11, 0);
  const pressSlots = distributeInsideRect(rect, pressIds.length, 0.17, 1);
  const jokerInsideSlots = distributeInsideRect(rect, jokerIds.length, 0.28, 1);

  const frameCount = 6;
  const snapshots: Snapshot[] = [];

  for (let k = 0; k < frameCount; k++) {
    const players = new Map<string, Vec>();
    const useJoker = jokerIds.length > 0 && k % 3 === 2;
    const holderIdx = (k * 2) % Math.max(1, possessionIds.length);
    const holderJokerIdx = k % Math.max(1, jokerIds.length);

    possessionIds.forEach((id, i) => {
      const base = possessionSlots[i] ?? center;
      if (spec.hasExplicitExterior) {
        players.set(id, clampAbs(base));
      } else {
        const shiftX = (k % 2 === 0 ? -1.1 : 1.1) * (i % 2 === 0 ? 1 : -1);
        const shiftY = (k % 3 === 1 ? 1.1 : -0.9) * (i % 2 === 0 ? -1 : 1);
        players.set(id, {
          x: clampNum(base.x + shiftX, innerBounds.minX, innerBounds.maxX),
          y: clampNum(base.y + shiftY, innerBounds.minY, innerBounds.maxY),
        });
      }
    });

    const refPos = players.get(possessionIds[holderIdx]) ?? center;
    jokerIds.forEach((id, j) => {
      if (spec.hasExplicitExterior) {
        const isTop = j % 2 === 0;
        const x = clampNum(
          center.x + (refPos.x - center.x) * 0.55 + (j >= 2 ? (j % 2 === 0 ? -10 : 10) : 0),
          rect[0].x + 4,
          rect[1].x - 4
        );
        const y = isTop
          ? Math.max(s.minY + 2, rect[0].y - 5.5)
          : Math.min(s.maxY - 2, rect[2].y + 5.5);
        players.set(id, clampAbs({ x, y }));
      } else {
        const base = jokerInsideSlots[j] ?? center;
        players.set(id, {
          x: clampNum(vLerp(base, refPos, 0.22).x, innerBounds.minX, innerBounds.maxX),
          y: clampNum(vLerp(base, refPos, 0.22).y, innerBounds.minY, innerBounds.maxY),
        });
      }
    });

    const holderId = useJoker ? jokerIds[holderJokerIdx] : possessionIds[holderIdx];
    const prelimBall = players.get(holderId) ?? center;

    pressIds.forEach((id, i) => {
      const base = pressSlots[i] ?? center;
      const shifted = vLerp(base, prelimBall, i === 0 ? 0.36 : 0.18);
      players.set(id, {
        x: clampNum(shifted.x, innerBounds.minX, innerBounds.maxX),
        y: clampNum(shifted.y, innerBounds.minY, innerBounds.maxY),
      });
    });

    if (!spec.hasExplicitExterior) {
      separateInsideBounds(
        players,
        [...possessionIds, ...pressIds, ...jokerIds],
        innerBounds,
        5.0
      );
    }

    const realBallPos = players.get(holderId) ?? center;
    snapshots.push({ players, balls: [{ ...realBallPos }] });
  }

  const equipment: PitchEquipment[] = rect.map((pt, v) => ({
    id: `ai-rondo-cone-0-${v}`,
    tipo: 'cono',
    x: Number(pt.x.toFixed(2)),
    y: Number(pt.y.toFixed(2)),
    color: '#f97316',
    rotation: 0,
    scale: 0.85,
  }));

  const frames: AnimationFrame[] = snapshots.map((snap, k) => {
    const jugadores: PitchPlayer[] = orderedIds.map((id) => {
      const meta = metas.get(id) as PlayerMeta;
      const pos = clampAbs(snap.players.get(id) ?? center);
      return {
        id,
        dorsal: meta.dorsal,
        nombre: formatTeamPlayerName(meta.equipo, meta.dorsal),
        equipo: meta.equipo,
        ...(meta.customColor ? { customColor: meta.customColor } : {}),
        ...(meta.customTextColor ? { customTextColor: meta.customTextColor } : {}),
        ...(meta.sigla ? { sigla: meta.sigla } : {}),
        x: Number(pos.x.toFixed(2)),
        y: Number(pos.y.toFixed(2)),
      };
    });
    const pelotas: PitchBall[] = snap.balls.map((b, m) => ({
      id: `ai-ball-${m}`,
      x: Number(clampAbs(b).x.toFixed(2)),
      y: Number(clampAbs(b).y.toFixed(2)),
    }));
    return {
      id: `ai-frame-${k}`,
      paso: k + 1,
      jugadores,
      pelotas,
      flechas: buildPassArrowsFromSnapshots(snapshots, k, clampAbs),
      zonas: [makeZoneFromPoints(`ai-rondo-zone-${k}-0`, rect, '#facc15', 0.08)],
      textos: [],
    };
  });

  const summary = `Espacio reducido ${teams.length} ${teams.length === 1 ? 'equipo' : 'equipos'}${
    spec.jokers > 0 ? ` + ${spec.jokers} ${spec.jokers === 1 ? 'comodín' : 'comodines'}` : ''
  }`;
  return applyRondoSpecRefinements({ frames, equipment, summary }, spec, options);
}

/**
 * Computes exterior perimeter slots around `outerRect` offset slightly outward so exterior
 * supports/comodines never overlap corner cones, border platos, or dashed grid lines.
 */
function sampleGridExteriorSlots(
  outerRect: Vec[],
  count: number,
  rows: number,
  cols: number,
  clampAbs: (p: Vec) => Vec
): Vec[] {
  if (count <= 0) return [];
  const x1 = outerRect[0].x;
  const x2 = outerRect[1].x;
  const y1 = outerRect[0].y;
  const y2 = outerRect[2].y;
  const gW = x2 - x1;
  const gH = y2 - y1;
  const outOffsetX = Math.max(3.6, gW * 0.06);
  const outOffsetY = Math.max(3.8, gH * 0.065);

  // Build candidate midpoints of every exterior cell edge (never on corners or border platos!)
  const candidates: Vec[] = [];
  for (let c = 0; c < cols; c++) {
    candidates.push({ x: x1 + ((c + 0.5) / cols) * gW, y: y1 - outOffsetY });
  }
  for (let r = 0; r < rows; r++) {
    candidates.push({ x: x2 + outOffsetX, y: y1 + ((r + 0.5) / rows) * gH });
  }
  for (let c = cols - 1; c >= 0; c--) {
    candidates.push({ x: x1 + ((c + 0.5) / cols) * gW, y: y2 + outOffsetY });
  }
  for (let r = rows - 1; r >= 0; r--) {
    candidates.push({ x: x1 - outOffsetX, y: y1 + ((r + 0.5) / rows) * gH });
  }

  if (count <= candidates.length) {
    const picked: Vec[] = [];
    const step = candidates.length / count;
    for (let i = 0; i < count; i++) {
      const idx = Math.floor(i * step) % candidates.length;
      picked.push(clampAbs(candidates[idx]));
    }
    return picked;
  }

  // Fallback for very high exterior counts: sample expanded perimeter
  const expanded = makeRectPolygon(
    x1 - outOffsetX,
    y1 - outOffsetY,
    x2 + outOffsetX,
    y2 + outOffsetY
  );
  return samplePerimeter(expanded, count, false).map(clampAbs);
}

/**
 * Isolated helper for Matrix Quadrant Grids (F x C: 2x2, 3x3, 3x4, etc.).
 * - 4 corner cones + small border platos at internal grid intersections.
 * - Dashed internal dividing lines for F rows and C columns.
 * - Exact 1..N per-team counts (zero filler), >= 8% margin inside each cell.
 * - Supports opposite-diagonal placement, per-quadrant pairs, center joker, and exterior supports.
 */
function buildGridQuadrantsFrames(
  spec: RondoSpec,
  options: RondoBuildOptions
): RondoBuildResult {
  const g = spec.gridSpec ?? {
    rows: 2,
    cols: 2,
    oppositeDiagonal: false,
    perQuadrantPairs: false,
    perCellVs: false,
    centerJoker: false,
    exteriorSupportsCount: 0,
    hasExplicitNumericVs: false,
  };
  const { rows, cols } = g;
  const totalCells = rows * cols;
  const s = options.surface;
  const W = s.maxX - s.minX;
  const H = s.maxY - s.minY;
  const clampAbs = (p: Vec): Vec => ({
    x: clampNum(p.x, s.minX, s.maxX),
    y: clampNum(p.y, s.minY, s.maxY),
  });

  const hasExteriorPlayers =
    spec.exteriorColoredSequence.length > 0 ||
    g.exteriorSupportsCount > 0 ||
    (spec.jokers > 0 && !g.centerJoker);

  const padX = hasExteriorPlayers ? W * 0.13 : totalCells >= 9 ? W * 0.05 : W * 0.08;
  const padY = hasExteriorPlayers ? H * 0.13 : totalCells >= 9 ? H * 0.05 : H * 0.08;
  const gx1 = s.minX + padX;
  const gx2 = s.maxX - padX;
  const gy1 = s.minY + padY;
  const gy2 = s.maxY - padY;
  const gW = gx2 - gx1;
  const gH = gy2 - gy1;
  const outerRect = makeRectPolygon(gx1, gy1, gx2, gy2);
  const center: Vec = { x: (gx1 + gx2) / 2, y: (gy1 + gy2) / 2 };

  const cellRectAt = (r: number, c: number): Vec[] =>
    makeRectPolygon(
      gx1 + (c / cols) * gW,
      gy1 + (r / rows) * gH,
      gx1 + ((c + 1) / cols) * gW,
      gy1 + ((r + 1) / rows) * gH
    );

  const cellBoundsAt = (r: number, c: number) => {
    const cw = gW / cols;
    const ch = gH / rows;
    const mx = cw * (g.perCellVs ? 0.1 : 0.12);
    const my = ch * (g.perCellVs ? 0.1 : 0.12);
    return {
      minX: gx1 + c * cw + mx,
      maxX: gx1 + (c + 1) * cw - mx,
      minY: gy1 + r * ch + my,
      maxY: gy1 + (r + 1) * ch - my,
    };
  };

  // Resolve exact interior team counts (1..N per color, never extra filler).
  // When explicit per-zone NvM is requested (e.g. "3x3 con 2vs2 por zona"), populate EVERY cell
  // with N vs M players so all rows*cols sub-zones match the exact requested density!
  const teamA: 'A' | 'B' | 'C' | 'D' = spec.teamOrder[0] ?? 'A';
  const teamB: 'A' | 'B' | 'C' | 'D' = spec.teamOrder[1] ?? (teamA === 'A' ? 'B' : 'A');

  let countA = spec.outer;
  let countB = spec.inner;
  if (g.perCellVs) {
    countA = clampInt(spec.outer * totalCells, totalCells, 45);
    countB = clampInt(spec.inner * totalCells, totalCells, 45);
  } else if (spec.interiorTeams.length >= 2) {
    countA = spec.interiorTeams[0].count;
    countB = spec.interiorTeams[1].count;
  } else if (g.hasExplicitNumericVs) {
    countA = spec.outer;
    countB = spec.inner;
  } else if (g.perQuadrantPairs) {
    const splitA = spec.colorSplits[teamA]?.total ?? 0;
    const splitB = spec.colorSplits[teamB]?.total ?? 0;
    const isOnePerCell = (splitA <= 1 && splitB <= 1) || (splitA === 0 && splitB === 0);
    countA = isOnePerCell ? totalCells : Math.max(1, splitA);
    countB = isOnePerCell ? totalCells : Math.max(1, splitB);
  } else if (Object.keys(spec.colorSplits).length > 0) {
    countA = spec.colorSplits[teamA]?.total ?? spec.outer;
    countB = spec.colorSplits[teamB]?.total ?? spec.inner;
  }

  const { metas, orderedIds, register } = buildMetaRegistry();

  const teamAIds = Array.from({ length: countA }, (_, i) => {
    const id = `${teamA}-grid-${i + 1}`;
    register(id, teamA);
    return id;
  });
  const teamBIds = Array.from({ length: countB }, (_, i) => {
    const id = `${teamB}-grid-${i + 1}`;
    register(id, teamB);
    return id;
  });

  // Center joker ("1 comodín en el centro" / "en el cruce central")
  const centerJokerIds: string[] = [];
  if (g.centerJoker) {
    const id = 'N-grid-center-1';
    register(id, 'neutral');
    centerJokerIds.push(id);
  }

  // Exterior supports / jokers
  const exteriorEntries: Array<{ id: string; team: PitchTeamId }> = [];
  if (spec.exteriorColoredSequence.length > 0) {
    spec.exteriorColoredSequence.forEach((team, idx) => {
      const id = `${team}-gext-${idx + 1}`;
      register(id, team);
      exteriorEntries.push({ id, team });
    });
  } else {
    const extCount =
      g.exteriorSupportsCount > 0
        ? g.exteriorSupportsCount
        : g.centerJoker
          ? Math.max(0, spec.jokers - 1)
          : spec.jokers;
    for (let j = 0; j < extCount; j++) {
      const id = `N-gext-${j + 1}`;
      register(id, 'neutral');
      exteriorEntries.push({ id, team: 'neutral' });
    }
  }

  // Assign each interior player to a cell (r, c)
  const playerCell = new Map<string, { r: number; c: number }>();
  const cellGroups = new Map<string, string[]>();
  const assignToCell = (id: string, r: number, c: number) => {
    playerCell.set(id, { r, c });
    const key = `${r},${c}`;
    const list = cellGroups.get(key) ?? [];
    list.push(id);
    cellGroups.set(key, list);
  };

  if (g.oppositeDiagonal) {
    // Top-right (0, cols - 1) and bottom-left (rows - 1, 0), leaving other cells free for runs
    const diagCells: Array<{ r: number; c: number }> = [
      { r: 0, c: cols - 1 },
      { r: rows - 1, c: 0 },
    ];
    teamAIds.forEach((id, i) => {
      const cell = diagCells[i % 2];
      assignToCell(id, cell.r, cell.c);
    });
    teamBIds.forEach((id, i) => {
      const cell = diagCells[i % 2];
      assignToCell(id, cell.r, cell.c);
    });
  } else {
    // Cell-by-cell distribution across all F x C quadrants (1 pair per cell until N is reached)
    const allCells: Array<{ r: number; c: number }> = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        allCells.push({ r, c });
      }
    }
    teamAIds.forEach((id, i) => {
      const cell = allCells[i % allCells.length];
      assignToCell(id, cell.r, cell.c);
    });
    teamBIds.forEach((id, i) => {
      const cell = allCells[i % allCells.length];
      assignToCell(id, cell.r, cell.c);
    });
  }

  // Compute base positions strictly inside each assigned cell (>= 14% inner margin)
  const basePos = new Map<string, Vec>();
  const teamASet = new Set(teamAIds);
  cellGroups.forEach((ids, key) => {
    const [rStr, cStr] = key.split(',');
    const r = parseInt(rStr, 10);
    const c = parseInt(cStr, 10);
    const rect = cellRectAt(r, c);
    if (g.perCellVs) {
      const aIds = ids.filter((id) => teamASet.has(id));
      const bIds = ids.filter((id) => !teamASet.has(id));
      const aSlots = distributeInsideRect(rect, aIds.length, 0.14, 0);
      const bSlots = distributeInsideRect(rect, bIds.length, 0.16, 1);
      aIds.forEach((id, idx) => basePos.set(id, aSlots[idx] ?? center));
      bIds.forEach((id, idx) => basePos.set(id, bSlots[idx] ?? center));
    } else {
      const slots = distributeInsideRect(rect, ids.length, 0.16, (r + c) % 2);
      ids.forEach((id, idx) => {
        basePos.set(id, slots[idx] ?? center);
      });
    }
  });

  const exteriorSlots = sampleGridExteriorSlots(
    outerRect,
    exteriorEntries.length,
    rows,
    cols,
    clampAbs
  );

  // Equipment: 4 corner cones + small platos at border intersections (built upfront for clearance checks)
  const equipment: PitchEquipment[] = [];
  outerRect.forEach((pt, v) => {
    equipment.push({
      id: `ai-grid-cone-${v}`,
      tipo: 'cono',
      x: Number(pt.x.toFixed(2)),
      y: Number(pt.y.toFixed(2)),
      color: '#f97316',
      rotation: 0,
      scale: 0.85,
    });
  });
  for (let c = 1; c < cols; c++) {
    const x = gx1 + (c / cols) * gW;
    equipment.push(
      {
        id: `ai-grid-plato-top-${c}`,
        tipo: 'plato',
        x: Number(x.toFixed(2)),
        y: Number(gy1.toFixed(2)),
        color: '#facc15',
        rotation: 0,
        scale: 0.65,
      },
      {
        id: `ai-grid-plato-bot-${c}`,
        tipo: 'plato',
        x: Number(x.toFixed(2)),
        y: Number(gy2.toFixed(2)),
        color: '#facc15',
        rotation: 0,
        scale: 0.65,
      }
    );
  }
  for (let r = 1; r < rows; r++) {
    const y = gy1 + (r / rows) * gH;
    equipment.push(
      {
        id: `ai-grid-plato-left-${r}`,
        tipo: 'plato',
        x: Number(gx1.toFixed(2)),
        y: Number(y.toFixed(2)),
        color: '#facc15',
        rotation: 0,
        scale: 0.65,
      },
      {
        id: `ai-grid-plato-right-${r}`,
        tipo: 'plato',
        x: Number(gx2.toFixed(2)),
        y: Number(y.toFixed(2)),
        color: '#facc15',
        rotation: 0,
        scale: 0.65,
      }
    );
  }
  // Internal grid intersections so an N×M emparrillado displays complete (cols+1)×(rows+1) grid markers
  for (let r = 1; r < rows; r++) {
    const y = gy1 + (r / rows) * gH;
    for (let c = 1; c < cols; c++) {
      const x = gx1 + (c / cols) * gW;
      equipment.push({
        id: `ai-grid-plato-in-${r}-${c}`,
        tipo: 'plato',
        x: Number(x.toFixed(2)),
        y: Number(y.toFixed(2)),
        color: '#facc15',
        rotation: 0,
        scale: 0.55,
      });
    }
  }

  // Build realistic passing sequence across interior teamA + compatible exterior supports / center joker
  const passPool: string[] = [...teamAIds];
  if (centerJokerIds.length > 0) passPool.push(...centerJokerIds);
  exteriorEntries.forEach((e) => {
    if (e.team === 'neutral' || e.team === teamA) {
      passPool.push(e.id);
    }
  });

  const frameCount = 6;
  const freeDiagCells: Array<{ r: number; c: number }> = [
    { r: 0, c: 0 },
    { r: rows - 1, c: cols - 1 },
  ];
  const exteriorIdSet = new Set(exteriorEntries.map((e) => e.id));
  const extEdgeIdx = exteriorEntries.map((_, idx) =>
    exteriorSlots[idx] ? findNearestPolygonEdge(exteriorSlots[idx], outerRect)?.edgeIndex ?? idx % 4 : idx % 4
  );

  const snapshots: Snapshot[] = [];
  let prevPlayers: Map<string, Vec> | null = null;
  let prevHolderId: string | null = null;

  for (let k = 0; k < frameCount; k++) {
    const players = new Map<string, Vec>();

    exteriorEntries.forEach((entry, idx) => {
      players.set(entry.id, clampAbs(prevPlayers?.get(entry.id) ?? exteriorSlots[idx] ?? center));
    });

    centerJokerIds.forEach((id) => {
      const offsetX = k % 2 === 0 ? 2.6 : -2.6;
      const offsetY = k % 3 === 1 ? 2.4 : -2.4;
      players.set(id, clampAbs({ x: center.x + offsetX, y: center.y + offsetY }));
    });

    const holderId = passPool[k % Math.max(1, passPool.length)] ?? teamAIds[0];

    teamAIds.forEach((id, i) => {
      const cell = playerCell.get(id) ?? { r: 0, c: 0 };
      const base = basePos.get(id) ?? center;
      if (g.oppositeDiagonal && k >= 2 && i === k % teamAIds.length && freeDiagCells.length > 0) {
        // Off-the-ball desmarque into one of the free diagonal quadrants
        const target = freeDiagCells[k % freeDiagCells.length];
        const targetRect = cellRectAt(target.r, target.c);
        const targetPos = distributeInsideRect(targetRect, 1, 0.2, 0)[0] ?? base;
        players.set(id, clampAbs(targetPos));
      } else {
        const bounds = cellBoundsAt(cell.r, cell.c);
        const dx = (k % 2 === 0 ? 0.9 : -0.9) * (i % 2 === 0 ? 1 : -1);
        const dy = (k % 3 === 1 ? 0.9 : -0.7) * (i % 2 === 0 ? -1 : 1);
        players.set(id, {
          x: clampNum(base.x + dx, bounds.minX, bounds.maxX),
          y: clampNum(base.y + dy, bounds.minY, bounds.maxY),
        });
      }
    });

    const prelimBall = players.get(holderId) ?? center;
    teamBIds.forEach((id, i) => {
      const cell = playerCell.get(id) ?? { r: 0, c: 0 };
      const bounds = cellBoundsAt(cell.r, cell.c);
      const base = basePos.get(id) ?? center;
      const shifted = vLerp(base, prelimBall, i === 0 ? 0.24 : 0.14);
      players.set(id, {
        x: clampNum(shifted.x, bounds.minX, bounds.maxX),
        y: clampNum(shifted.y, bounds.minY, bounds.maxY),
      });
    });

    // Separate players inside each cell so nobody overlaps
    cellGroups.forEach((ids, key) => {
      const [rStr, cStr] = key.split(',');
      const bounds = cellBoundsAt(parseInt(rStr, 10), parseInt(cStr, 10));
      separateInsideBounds(
        players,
        ids,
        bounds,
        Math.min(4.6, (bounds.maxX - bounds.minX) * 0.44)
      );
    });

    // Parallel exterior lateral desmarque for any exterior supports around the grid
    if (k >= 1 && exteriorEntries.length > 0 && prevPlayers && prevHolderId) {
      const passerPos = prevPlayers.get(prevHolderId) ?? center;
      const defenders = teamBIds
        .map((id) => players.get(id))
        .filter((p): p is Vec => Boolean(p));
      exteriorEntries.forEach((entry, idx) => {
        const curPos = players.get(entry.id) ?? exteriorSlots[idx] ?? center;
        const others: Vec[] = [];
        players.forEach((pt, pid) => {
          if (pid !== entry.id) others.push(pt);
        });
        const refPos = entry.id === holderId ? passerPos : (players.get(holderId) ?? center);
        const slide = computeParallelExteriorSlide(
          curPos,
          refPos,
          defenders,
          outerRect,
          options.surface,
          {
            equipment: equipment.filter((e) => e.tipo === 'cono'),
            otherPlayers: others,
            edgeIndexOverride: extEdgeIdx[idx],
            encourageActiveSupport: true,
            preferSign: (k + idx) % 2 === 0 ? 1 : -1,
          }
        );
        players.set(entry.id, clampAbs(slide.pt));
      });
    }

    const realBallPos = players.get(holderId) ?? center;
    snapshots.push({ players, balls: [{ ...realBallPos }] });
    prevPlayers = players;
    prevHolderId = holderId;
  }

  // Internal dashed grid dividing lines
  const buildGridLines = (k: number): PitchArrow[] => {
    const lines: PitchArrow[] = [];
    for (let c = 1; c < cols; c++) {
      const x = Number((gx1 + (c / cols) * gW).toFixed(2));
      lines.push({
        id: `ai-grid-vline-${k}-${c}`,
        tipo: 'linea_discontinua',
        x1: x,
        y1: Number(gy1.toFixed(2)),
        x2: x,
        y2: Number(gy2.toFixed(2)),
        color: '#facc15',
      });
    }
    for (let r = 1; r < rows; r++) {
      const y = Number((gy1 + (r / rows) * gH).toFixed(2));
      lines.push({
        id: `ai-grid-hline-${k}-${r}`,
        tipo: 'linea_discontinua',
        x1: Number(gx1.toFixed(2)),
        y1: y,
        x2: Number(gx2.toFixed(2)),
        y2: y,
        color: '#facc15',
      });
    }
    return lines;
  };

  const frames: AnimationFrame[] = snapshots.map((snap, k) => {
    const jugadores: PitchPlayer[] = orderedIds.map((id) => {
      const meta = metas.get(id) as PlayerMeta;
      const pos = clampAbs(snap.players.get(id) ?? center);
      return {
        id,
        dorsal: meta.dorsal,
        nombre: formatTeamPlayerName(meta.equipo, meta.dorsal),
        equipo: meta.equipo,
        ...(meta.customColor ? { customColor: meta.customColor } : {}),
        ...(meta.customTextColor ? { customTextColor: meta.customTextColor } : {}),
        ...(meta.sigla ? { sigla: meta.sigla } : {}),
        x: Number(pos.x.toFixed(2)),
        y: Number(pos.y.toFixed(2)),
      };
    });
    const pelotas: PitchBall[] = snap.balls.map((b, m) => ({
      id: `ai-ball-${m}`,
      x: Number(clampAbs(b).x.toFixed(2)),
      y: Number(clampAbs(b).y.toFixed(2)),
    }));
    return {
      id: `ai-frame-${k}`,
      paso: k + 1,
      jugadores,
      pelotas,
      flechas: [
        ...buildGridLines(k),
        ...buildPassArrowsFromSnapshots(snapshots, k, clampAbs, exteriorIdSet),
      ],
      zonas: [makeZoneFromPoints(`ai-grid-zone-${k}`, outerRect, '#facc15', 0.06)],
      textos: [],
    };
  });

  const totalNeutral = centerJokerIds.length + exteriorEntries.filter((e) => e.team === 'neutral').length;
  const vsLabel = g.perCellVs ? `${spec.outer}v${spec.inner} por zona` : `${countA}v${countB}`;
  const summary = `Grilla ${rows}x${cols} (${totalCells} cuadrantes) — ${vsLabel}${
    totalNeutral > 0 ? ` + ${totalNeutral} ${totalNeutral === 1 ? 'comodín' : 'comodines'}` : ''
  }`;
  return applyRondoSpecRefinements({ frames, equipment, summary }, spec, options);
}

/**
 * Isolated helper for Horizontal Zones / Bands across the pitch (e.g. 3 or 4 horizontal zones
 * on full pitch with optional center vertical line and both goalkeepers preserved).
 */
function buildHorizontalZonesFrames(
  spec: RondoSpec,
  options: RondoBuildOptions
): RondoBuildResult {
  const hz = spec.horizontalZonesSpec ?? {
    zoneCount: 3,
    withCenterVerticalLine: false,
    withGoalkeepers: false,
  };
  const s = options.surface;
  const W = s.maxX - s.minX;
  const H = s.maxY - s.minY;
  const midX = (s.minX + s.maxX) / 2;
  const clampAbs = (p: Vec): Vec => ({
    x: clampNum(p.x, s.minX, s.maxX),
    y: clampNum(p.y, s.minY, s.maxY),
  });

  const teamA: 'A' | 'B' | 'C' | 'D' = spec.teamOrder[0] ?? 'A';
  const teamB: 'A' | 'B' | 'C' | 'D' = spec.teamOrder[1] ?? (teamA === 'A' ? 'B' : 'A');

  // Exact outfield counts (1..N per color)
  const rawA = spec.colorSplits[teamA]?.total ?? spec.outer;
  const rawB = spec.colorSplits[teamB]?.total ?? spec.inner;
  const outfieldA = Math.max(1, hz.withGoalkeepers && rawA >= 11 ? 10 : rawA);
  const outfieldB = Math.max(1, hz.withGoalkeepers && rawB >= 11 ? 10 : rawB);

  const { metas, orderedIds, register } = buildMetaRegistry();
  const gkIds = new Set<string>();

  let gkAId: string | null = null;
  let gkBId: string | null = null;
  if (hz.withGoalkeepers) {
    gkAId = `${teamA}-hz-gk`;
    register(gkAId, teamA);
    gkIds.add(gkAId);
    gkBId = `${teamB}-hz-gk`;
    register(gkBId, teamB);
    gkIds.add(gkBId);
  }

  const teamAIds = Array.from({ length: outfieldA }, (_, i) => {
    const id = `${teamA}-hz-${i + 1}`;
    register(id, teamA);
    return id;
  });
  const teamBIds = Array.from({ length: outfieldB }, (_, i) => {
    const id = `${teamB}-hz-${i + 1}`;
    register(id, teamB);
    return id;
  });
  const jokerIds = Array.from({ length: spec.jokers + spec.insideJokers }, (_, j) => {
    const id = `N-hz-c-${j + 1}`;
    register(id, 'neutral');
    return id;
  });

  // Band rects for Team A (left-to-center) and Team B (center-to-right)
  const bandH = H / hz.zoneCount;
  const bandRectFor = (bandIdx: number, side: 'left' | 'right' | 'center'): Vec[] => {
    const y1 = s.minY + bandIdx * bandH;
    const y2 = s.minY + (bandIdx + 1) * bandH;
    if (side === 'left') {
      return makeRectPolygon(s.minX + W * 0.12, y1, s.minX + W * 0.56, y2);
    }
    if (side === 'right') {
      return makeRectPolygon(s.minX + W * 0.44, y1, s.maxX - W * 0.12, y2);
    }
    return makeRectPolygon(s.minX + W * 0.35, y1, s.minX + W * 0.65, y2);
  };

  const basePos = new Map<string, Vec>();
  const playerBand = new Map<string, number>();

  const distributeTeamAcrossBands = (ids: string[], side: 'left' | 'right') => {
    const buckets: string[][] = Array.from({ length: hz.zoneCount }, () => []);
    ids.forEach((id, i) => {
      const bIdx = i % hz.zoneCount;
      buckets[bIdx].push(id);
      playerBand.set(id, bIdx);
    });
    buckets.forEach((bucket, bIdx) => {
      if (bucket.length === 0) return;
      const rect = bandRectFor(bIdx, side);
      const slots = distributeInsideRect(rect, bucket.length, 0.14, side === 'left' ? 0 : 1);
      bucket.forEach((id, idx) => {
        basePos.set(id, slots[idx] ?? { x: midX, y: 50 });
      });
    });
  };

  distributeTeamAcrossBands(teamAIds, 'left');
  distributeTeamAcrossBands(teamBIds, 'right');

  jokerIds.forEach((id, j) => {
    const bIdx = Math.floor(hz.zoneCount / 2);
    playerBand.set(id, bIdx);
    const rect = bandRectFor(bIdx, 'center');
    const slots = distributeInsideRect(rect, jokerIds.length, 0.16, 0);
    basePos.set(id, slots[j] ?? { x: midX, y: 50 });
  });

  const passPool: string[] = [
    ...(gkAId ? [gkAId] : []),
    ...teamAIds,
    ...jokerIds,
  ];

  const frameCount = 6;
  const snapshots: Snapshot[] = Array.from({ length: frameCount }, (_, k) => {
    const players = new Map<string, Vec>();

    if (gkAId) {
      players.set(gkAId, clampAbs({ x: s.minX + 3.2, y: 50 }));
    }
    if (gkBId) {
      players.set(gkBId, clampAbs({ x: s.maxX - 3.2, y: 50 }));
    }

    const holderId = passPool[k % Math.max(1, passPool.length)] ?? teamAIds[0];

    teamAIds.forEach((id, i) => {
      const bIdx = playerBand.get(id) ?? 0;
      const base = basePos.get(id) ?? { x: midX - 10, y: 50 };
      const yMin = s.minY + bIdx * bandH + bandH * 0.12;
      const yMax = s.minY + (bIdx + 1) * bandH - bandH * 0.12;
      const advX = k * 1.4 + (i % 2 === 0 ? 1.0 : -0.8);
      players.set(id, {
        x: clampNum(base.x + advX, s.minX + 10, s.maxX - 10),
        y: clampNum(base.y + (k % 2 === 0 ? -0.8 : 0.8), yMin, yMax),
      });
    });

    jokerIds.forEach((id) => {
      const bIdx = playerBand.get(id) ?? 0;
      const base = basePos.get(id) ?? { x: midX, y: 50 };
      const yMin = s.minY + bIdx * bandH + bandH * 0.12;
      const yMax = s.minY + (bIdx + 1) * bandH - bandH * 0.12;
      players.set(id, {
        x: clampNum(base.x + (k - 2) * 1.5, s.minX + 16, s.maxX - 16),
        y: clampNum(base.y, yMin, yMax),
      });
    });

    const prelimBall = players.get(holderId) ?? { x: midX, y: 50 };
    teamBIds.forEach((id, i) => {
      const bIdx = playerBand.get(id) ?? 0;
      const base = basePos.get(id) ?? { x: midX + 10, y: 50 };
      const yMin = s.minY + bIdx * bandH + bandH * 0.12;
      const yMax = s.minY + (bIdx + 1) * bandH - bandH * 0.12;
      const shifted = vLerp(base, prelimBall, i === 0 ? 0.22 : 0.12);
      players.set(id, {
        x: clampNum(shifted.x, s.minX + 10, s.maxX - 10),
        y: clampNum(shifted.y, yMin, yMax),
      });
    });

    separateInsideBounds(
      players,
      [...teamAIds, ...teamBIds, ...jokerIds],
      { minX: s.minX + 8, maxX: s.maxX - 8, minY: s.minY + 4, maxY: s.maxY - 4 },
      4.5
    );

    const realBallPos = players.get(holderId) ?? { x: midX, y: 50 };
    return { players, balls: [{ ...realBallPos }] };
  });

  // Small platos on both touchlines marking each horizontal band divider
  const equipment: PitchEquipment[] = [];
  for (let i = 1; i < hz.zoneCount; i++) {
    const y = Number((s.minY + i * bandH).toFixed(2));
    equipment.push(
      {
        id: `ai-hz-plato-l-${i}`,
        tipo: 'plato',
        x: Number(s.minX.toFixed(2)),
        y,
        color: '#facc15',
        rotation: 0,
        scale: 0.65,
      },
      {
        id: `ai-hz-plato-r-${i}`,
        tipo: 'plato',
        x: Number(s.maxX.toFixed(2)),
        y,
        color: '#facc15',
        rotation: 0,
        scale: 0.65,
      }
    );
  }

  const buildBandLines = (k: number): PitchArrow[] => {
    const lines: PitchArrow[] = [];
    for (let i = 1; i < hz.zoneCount; i++) {
      const y = Number((s.minY + i * bandH).toFixed(2));
      lines.push({
        id: `ai-hz-hline-${k}-${i}`,
        tipo: 'linea_discontinua',
        x1: Number(s.minX.toFixed(2)),
        y1: y,
        x2: Number(s.maxX.toFixed(2)),
        y2: y,
        color: '#facc15',
      });
    }
    if (hz.withCenterVerticalLine) {
      lines.push({
        id: `ai-hz-vline-${k}`,
        tipo: 'linea_discontinua',
        x1: Number(midX.toFixed(2)),
        y1: Number(s.minY.toFixed(2)),
        x2: Number(midX.toFixed(2)),
        y2: Number(s.maxY.toFixed(2)),
        color: '#facc15',
      });
    }
    return lines;
  };

  const bandColors = ['#38bdf8', '#facc15', '#34d399', '#a78bfa', '#f97316'];
  const frames: AnimationFrame[] = snapshots.map((snap, k) => {
    const jugadores: PitchPlayer[] = orderedIds.map((id) => {
      const meta = metas.get(id) as PlayerMeta;
      const isGk = gkIds.has(id);
      const pos = clampAbs(snap.players.get(id) ?? { x: midX, y: 50 });
      return {
        id,
        dorsal: meta.dorsal,
        nombre: isGk
          ? `Arquero ${meta.equipo}`
          : formatTeamPlayerName(meta.equipo, meta.dorsal),
        ...(isGk ? { posicion: 'POR' } : {}),
        equipo: meta.equipo,
        ...(meta.customColor ? { customColor: meta.customColor } : {}),
        ...(meta.customTextColor ? { customTextColor: meta.customTextColor } : {}),
        ...(meta.sigla ? { sigla: meta.sigla } : {}),
        x: Number(pos.x.toFixed(2)),
        y: Number(pos.y.toFixed(2)),
      };
    });
    const pelotas: PitchBall[] = snap.balls.map((b, m) => ({
      id: `ai-ball-${m}`,
      x: Number(clampAbs(b).x.toFixed(2)),
      y: Number(clampAbs(b).y.toFixed(2)),
    }));
    const zonas: PitchZone[] = Array.from({ length: hz.zoneCount }, (_, i) => {
      const rect = makeRectPolygon(s.minX, s.minY + i * bandH, s.maxX, s.minY + (i + 1) * bandH);
      return makeZoneFromPoints(
        `ai-hz-band-${k}-${i}`,
        rect,
        bandColors[i % bandColors.length],
        0.04
      );
    });
    return {
      id: `ai-frame-${k}`,
      paso: k + 1,
      jugadores,
      pelotas,
      flechas: [...buildBandLines(k), ...buildPassArrowsFromSnapshots(snapshots, k, clampAbs)],
      zonas,
      textos: [],
    };
  });

  const summary = `${hz.zoneCount} zonas horizontales${
    hz.withCenterVerticalLine ? ' + línea vertical central' : ''
  }${hz.withGoalkeepers ? ' (con arqueros)' : ''}`;
  return applyRondoSpecRefinements({ frames, equipment, summary }, spec, options);
}

/**
 * Builds a complete multi-rondo or multizone reduced-space animation (up to 6 simultaneous
 * circuits, up to 4 teams + orange neutral jokers) with exact per-team counts, cones
 * strictly at vertices, and ball/pass arrows anchored to real player coordinates.
 */
function applyRondoSpecRefinements(
  result: RondoBuildResult,
  spec: RondoSpec,
  options: RondoBuildOptions
): RondoBuildResult {
  const needsJokerColor = Boolean(spec.jokerColor);
  const needsAllInside = Boolean(spec.allInsideBox && spec.layoutMode !== 'standard');
  const needsSidePlacement = Boolean(
    spec.jokerSides && spec.jokerSides.length > 0 && spec.jokers > 0 && !spec.jokersOnEdgeMidpoints
  );
  const needsGks = Boolean(spec.withGoalkeepers);
  if (!needsJokerColor && !needsAllInside && !needsSidePlacement && !needsGks) {
    const clearedFrames = enforceExteriorClearanceFromConesAndGoals(
      result.frames,
      result.equipment,
      options.surface
    );
    return { ...result, frames: clearedFrames };
  }

  let equipment = result.equipment.map((eq) => ({ ...eq }));
  let frames = result.frames.map((fg) => ({
    ...fg,
    jugadores: fg.jugadores.map((p) => ({ ...p })),
    zonas: fg.zonas.map((z) => ({ ...z })),
  }));

  // Compute active box from existing cones or zones
  const cones = equipment.filter((e) => e.tipo === 'cono' || e.tipo === 'plato');
  let boxMinX = 24;
  let boxMaxX = 76;
  let boxMinY = 20;
  let boxMaxY = 80;
  if (cones.length >= 2) {
    boxMinX = Math.min(...cones.map((c) => c.x));
    boxMaxX = Math.max(...cones.map((c) => c.x));
    boxMinY = Math.min(...cones.map((c) => c.y));
    boxMaxY = Math.max(...cones.map((c) => c.y));
  } else if (frames[0]?.zonas?.length) {
    const z0 = frames[0].zonas[0];
    if (z0.width > 0 && z0.height > 0) {
      boxMinX = z0.x;
      boxMaxX = z0.x + z0.width;
      boxMinY = z0.y;
      boxMaxY = z0.y + z0.height;
    }
  }

  // 1. "todos los jugadores dentro del cuadro": proportional box (>= 20x20 for 8+ players) & >= 6.5 separation
  if (needsAllInside && frames[0]) {
    const totalPlayers = frames[0].jugadores.length;
    const minSide = totalPlayers >= 8 ? Math.max(24, Math.min(62, totalPlayers * 3.8)) : 22;
    const curW = boxMaxX - boxMinX;
    const curH = boxMaxY - boxMinY;
    const cx = (boxMinX + boxMaxX) / 2;
    const cy = (boxMinY + boxMaxY) / 2;
    const targetW =
      spec.shape === 'rectangle'
        ? Math.max(curW, minSide * 1.25)
        : Math.max(curW, minSide);
    const targetH =
      spec.shape === 'rectangle'
        ? Math.min(Math.max(curH, minSide * 0.78), targetW / 1.52)
        : Math.max(curH, minSide);
    boxMinX = clampNum(cx - targetW / 2, options.surface.minX + 4, 42);
    boxMaxX = clampNum(cx + targetW / 2, 58, options.surface.maxX - 4);
    boxMinY = clampNum(cy - targetH / 2, options.surface.minY + 4, 42);
    boxMaxY = clampNum(cy + targetH / 2, 58, options.surface.maxY - 4);

    // Update 4 corner cones to match expanded box
    const nonCones = equipment.filter((e) => e.tipo !== 'cono');
    equipment = [
      ...nonCones,
      { id: 'ai-box-c0', tipo: 'cono', x: Number(boxMinX.toFixed(2)), y: Number(boxMinY.toFixed(2)), color: '#f97316', rotation: 0, scale: 0.8 },
      { id: 'ai-box-c1', tipo: 'cono', x: Number(boxMaxX.toFixed(2)), y: Number(boxMinY.toFixed(2)), color: '#f97316', rotation: 0, scale: 0.8 },
      { id: 'ai-box-c2', tipo: 'cono', x: Number(boxMaxX.toFixed(2)), y: Number(boxMaxY.toFixed(2)), color: '#f97316', rotation: 0, scale: 0.8 },
      { id: 'ai-box-c3', tipo: 'cono', x: Number(boxMinX.toFixed(2)), y: Number(boxMaxY.toFixed(2)), color: '#f97316', rotation: 0, scale: 0.8 },
    ];

    const padX = Math.max(3, (boxMaxX - boxMinX) * 0.1);
    const padY = Math.max(3, (boxMaxY - boxMinY) * 0.1);
    const ix1 = boxMinX + padX;
    const ix2 = boxMaxX - padX;
    const iy1 = boxMinY + padY;
    const iy2 = boxMaxY - padY;

    frames = frames.map((fg) => {
      const exteriorNeutrals = fg.jugadores.filter(
        (p) => p.equipo === 'neutral' && !p.id.includes('-in')
      );
      const interiorCandidates = fg.jugadores.filter(
        (p) => !(p.equipo === 'neutral' && !p.id.includes('-in'))
      );
      const placedInside = interiorCandidates.map((p, idx) => {
        const cols = Math.max(2, Math.ceil(Math.sqrt(interiorCandidates.length)));
        const rows = Math.max(2, Math.ceil(interiorCandidates.length / cols));
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const fx = cols <= 1 ? 0.5 : col / (cols - 1);
        const fy = rows <= 1 ? 0.5 : row / (rows - 1);
        const jitter = (row % 2 === 0 ? -1 : 1) * 1.2;
        const nextX =
          p.x >= ix1 && p.x <= ix2 && p.y >= iy1 && p.y <= iy2
            ? p.x
            : clampNum(ix1 + fx * (ix2 - ix1) + jitter, ix1, ix2);
        const nextY =
          p.x >= ix1 && p.x <= ix2 && p.y >= iy1 && p.y <= iy2
            ? p.y
            : clampNum(iy1 + fy * (iy2 - iy1), iy1, iy2);
        return {
          ...p,
          x: Number(nextX.toFixed(2)),
          y: Number(nextY.toFixed(2)),
        };
      });
      const separated = resolveFramePlayerCollisions(
        placedInside,
        [{ x: boxMinX, y: boxMinY, width: boxMaxX - boxMinX, height: boxMaxY - boxMinY }],
        MIN_PLAYER_SEPARATION
      );
      const oldCoords = new Map(fg.jugadores.map((p) => [p.id, { x: p.x, y: p.y }]));
      const nextPlayers = [...separated, ...exteriorNeutrals];
      const newCoords = new Map(nextPlayers.map((p) => [p.id, { x: p.x, y: p.y }]));
      const syncedBalls = fg.pelotas.map((b) => {
        for (const [pid, oldP] of oldCoords.entries()) {
          if (Math.hypot(b.x - oldP.x, b.y - oldP.y) <= 2.2) {
            const np = newCoords.get(pid);
            if (np) return { ...b, x: np.x, y: np.y };
          }
        }
        return { ...b };
      });
      return {
        ...fg,
        jugadores: nextPlayers,
        pelotas: syncedBalls,
        zonas: [
          {
            id: `ai-inside-box-${fg.paso}`,
            forma: 'rect',
            x: Number(boxMinX.toFixed(2)),
            y: Number(boxMinY.toFixed(2)),
            width: Number((boxMaxX - boxMinX).toFixed(2)),
            height: Number((boxMaxY - boxMinY).toFixed(2)),
            color: '#facc15',
            fillColor: '#facc15',
            strokeColor: '#facc15',
            fillOpacity: 0.08,
            strokeStyle: 'dashed',
          },
        ],
      };
    });
  }

  // 2. Apply explicit joker color & deterministic 4-side exterior joker placement (never displacing interior jokers)
  if (needsJokerColor || needsSidePlacement) {
    const sides = spec.jokerSides || [];
    const boxPoly: Vec[] = [
      { x: boxMinX, y: boxMinY },
      { x: boxMaxX, y: boxMinY },
      { x: boxMaxX, y: boxMaxY },
      { x: boxMinX, y: boxMaxY },
    ];
    frames = frames.map((fg) => {
      const exteriorNeutrals = fg.jugadores.filter(
        (p) => p.equipo === 'neutral' && !p.id.includes('-in') && !isPointInPolygon(p, boxPoly)
      );
      const sideCoords = new Map<string, { x: number; y: number }>();
      if (needsSidePlacement && exteriorNeutrals.length > 0 && sides.length > 0) {
        const refPoly =
          fg.zonas[0]?.forma === 'polygon' && fg.zonas[0].points && fg.zonas[0].points.length >= 3
            ? fg.zonas[0].points
            : boxPoly;
        const others = fg.jugadores
          .filter((p) => !exteriorNeutrals.some((en) => en.id === p.id))
          .map((p) => ({ x: p.x, y: p.y, equipo: p.equipo }));
        const slots = computeCleanExteriorAmplitudeSlots(
          refPoly,
          exteriorNeutrals.length,
          others,
          options.surface,
          {
            preferredSides: sides,
            amplitudeMode: Boolean(spec.jokerAmplitude || sides.length === 2),
            equipment,
          }
        );
        exteriorNeutrals.forEach((n, idx) => {
          const sl = slots[idx];
          if (sl) {
            sideCoords.set(n.id, {
              x: Number(clampNum(sl.x, 4, 96).toFixed(2)),
              y: Number(clampNum(sl.y, 4, 96).toFixed(2)),
            });
          }
        });
      }
      const oldSideCoords = new Map(fg.jugadores.map((p) => [p.id, { x: p.x, y: p.y }]));
      const nextPlayers = fg.jugadores.map((p) => {
        if (p.equipo !== 'neutral') return p;
        const sc = sideCoords.get(p.id);
        return {
          ...p,
          ...(spec.jokerColor ? { customColor: spec.jokerColor, customTextColor: '#0F172A' } : {}),
          ...(sc ? { x: sc.x, y: sc.y } : {}),
        };
      });
      const syncedBalls = fg.pelotas.map((b) => {
        for (const [pid, sc] of sideCoords.entries()) {
          const oldP = oldSideCoords.get(pid);
          if (oldP && Math.hypot(b.x - oldP.x, b.y - oldP.y) <= 2.2) {
            return { ...b, x: sc.x, y: sc.y };
          }
        }
        return { ...b };
      });
      return {
        ...fg,
        jugadores: nextPlayers,
        pelotas: syncedBalls,
      };
    });
  }

  // 3. Convention "N vs N + arqueros": add 2 inward-facing movable goals + 1 GK per side
  if (needsGks && frames[0]) {
    const boxCx = (boxMinX + boxMaxX) / 2;
    const cy = (boxMinY + boxMaxY) / 2;
    const leftGoalX = Number(clampNum(Math.max(6, boxMinX - 1), 6, 25).toFixed(2));
    const rightGoalX = Number(clampNum(Math.min(94, boxMaxX + 1), 75, 94).toFixed(2));
    const hasLeftGoal = equipment.some((e) => e.tipo === 'arco' && e.x < 35);
    const hasRightGoal = equipment.some((e) => e.tipo === 'arco' && e.x > 65);
    if (!hasLeftGoal) {
      equipment.push({
        id: 'ai-rondo-goal-left',
        tipo: 'arco',
        x: leftGoalX,
        y: Number(cy.toFixed(2)),
        color: '#ffffff',
        rotation: computeInwardGoalRotation(leftGoalX, cy, boxCx, cy),
        scale: 0.9,
      });
    }
    if (!hasRightGoal) {
      equipment.push({
        id: 'ai-rondo-goal-right',
        tipo: 'arco',
        x: rightGoalX,
        y: Number(cy.toFixed(2)),
        color: '#ffffff',
        rotation: computeInwardGoalRotation(rightGoalX, cy, boxCx, cy),
        scale: 0.9,
      });
    }

    const hasGkA = frames[0].jugadores.some((p) => p.equipo === 'A' && p.posicion === 'POR');
    const hasGkB = frames[0].jugadores.some((p) => p.equipo === 'B' && p.posicion === 'POR');
    const gkAX = Number(clampNum(leftGoalX + 3, 7, 28).toFixed(2));
    const gkBX = Number(clampNum(rightGoalX - 3, 72, 93).toFixed(2));
    frames = frames.map((fg) => {
      const nextPlayers = [...fg.jugadores];
      if (!hasGkA) {
        const nextDorsalA =
          nextPlayers.some((p) => p.equipo === 'A' && p.dorsal === 1)
            ? Math.max(2, ...nextPlayers.filter((p) => p.equipo === 'A').map((p) => p.dorsal)) + 1
            : 1;
        nextPlayers.unshift({
          id: 'A-rondo-gk',
          dorsal: nextDorsalA,
          nombre: 'Arquero A',
          equipo: 'A',
          posicion: 'POR',
          x: gkAX,
          y: Number(cy.toFixed(2)),
        });
      }
      if (!hasGkB) {
        const nextDorsalB =
          nextPlayers.some((p) => p.equipo === 'B' && p.dorsal === 1)
            ? Math.max(2, ...nextPlayers.filter((p) => p.equipo === 'B').map((p) => p.dorsal)) + 1
            : 1;
        nextPlayers.push({
          id: 'B-rondo-gk',
          dorsal: nextDorsalB,
          nombre: 'Arquero B',
          equipo: 'B',
          posicion: 'POR',
          x: gkBX,
          y: Number(cy.toFixed(2)),
        });
      }
      return { ...fg, jugadores: nextPlayers };
    });
  }

  frames = enforceExteriorClearanceFromConesAndGoals(frames, equipment, options.surface);
  return { ...result, equipment, frames };
}

export function buildRondoFrames(spec: RondoSpec, options: RondoBuildOptions): RondoBuildResult {
  if (spec.layoutMode === 'grid_quadrants') {
    return buildGridQuadrantsFrames(spec, options);
  }
  if (spec.layoutMode === 'horizontal_zones') {
    return buildHorizontalZonesFrames(spec, options);
  }
  if (spec.layoutMode === 'three_rectangles_corridor') {
    return buildThreeRectanglesCorridorFrames(spec, options);
  }
  if (spec.layoutMode === 'interior_vs_with_exterior') {
    return buildInteriorVsWithExteriorFrames(spec, options);
  }
  if (spec.layoutMode === 'four_team_reduced') {
    return buildMultiTeamReducedFrames(spec, options);
  }

  const { lengthM, widthM } = getPitchDimensionsMeters(options.pitchMode);
  const mx = lengthM / 100;
  const my = widthM / 100;
  const goalX = spec.finalization ? options.goalX ?? options.surface.maxX : null;
  const dir = goalX !== null && goalX < (options.surface.minX + options.surface.maxX) / 2 ? -1 : 1;

  const box: RondoSurface = { ...options.surface };
  if (goalX !== null) {
    if (dir === 1) box.maxX = Math.max(box.minX + 24, goalX - 24);
    else box.minX = Math.min(box.maxX - 24, goalX + 24);
  }

  const cells = computeCells(
    spec.modules,
    box,
    mx,
    my,
    getCorridorOrientation(options.pitchMode)
  );
  const geoms = cells.map((cell, i) => buildModuleGeometry(i, cell, spec));

  const toAbs = (g: ModuleGeometry, v: Vec): Vec => ({
    x: g.center.x + v.x / mx,
    y: g.center.y + v.y / my,
  });
  const clampAbs = (p: Vec): Vec => ({
    x: clampNum(p.x, options.surface.minX, options.surface.maxX),
    y: clampNum(p.y, options.surface.minY, options.surface.maxY),
  });

  // Players: support up to 4 team colors + neutral orange jokers (inside & outside)
  const { metas, orderedIds, register } = buildMetaRegistry();
  const outerTeams = spec.teamOrder.filter((t) => t !== 'B');
  const primaryOuterTeam: PitchTeamId = outerTeams[0] ?? 'A';
  const pressingTeam: PitchTeamId = spec.teamOrder.includes('B') ? 'B' : spec.teamOrder[1] ?? 'B';

  const states: ModuleState[] = geoms.map((g) => {
    const ring = Array.from({ length: spec.outer }, (_, i) => {
      const teamForSlot: PitchTeamId =
        outerTeams.length > 1 ? outerTeams[i % outerTeams.length] : primaryOuterTeam;
      const id = `${teamForSlot}-r${g.index + 1}-p${i + 1}`;
      register(id, teamForSlot);
      return id;
    });
    const jokers = Array.from({ length: spec.jokers }, (_, j) => {
      const id = `N-r${g.index + 1}-c${j + 1}`;
      register(id, 'neutral');
      return id;
    });
    const insideJokers = Array.from({ length: spec.insideJokers }, (_, j) => {
      const id = `N-r${g.index + 1}-in${j + 1}`;
      register(id, 'neutral');
      return id;
    });
    return {
      geom: g,
      ring,
      jokers,
      insideJokers,
      holder: { kind: 'ring', i: g.index % spec.outer },
    };
  });

  const presserGroups: string[][] = geoms.map((g) =>
    Array.from({ length: spec.inner }, (_, j) => {
      const id = `${pressingTeam}-r${g.index + 1}-p${j + 1}`;
      register(id, pressingTeam);
      return id;
    })
  );

  const circuitFrames = clampInt(spec.outer + 2, 5, 8);
  const rotationFrame = circuitFrames - 2;
  const snapshots: Snapshot[] = [];
  const lastPasserSlot: number[] = states.map((s) => s.holder.i);
  const modulePolysAbs = geoms.map((g) => g.vertices.map((v) => toAbs(g, v)));
  const moduleConesByMod: PitchEquipment[][] = modulePolysAbs.map((pts, m) =>
    pts.map((p, v) => ({
      id: `ai-rondo-cone-${m}-${v}`,
      tipo: 'cono' as const,
      x: Number(p.x.toFixed(2)),
      y: Number(p.y.toFixed(2)),
      color: '#f97316',
      rotation: 0,
      scale: 0.8,
    }))
  );

  // Precompute clean exterior base positions & cone-edge indices for exterior perimeter players
  const ringBaseOutsideByMod: Vec[][] = states.map((st, m) => {
    const polyAbs = modulePolysAbs[m];
    const edges = getPolygonEdges(polyAbs);
    return st.geom.ringSlots.map((slotRel) => {
      const rawAbs = toAbs(st.geom, slotRel);
      if (spec.allInsideBox || spec.onVertices || edges.length === 0) {
        return clampAbs(rawAbs);
      }
      const nearest = findNearestPolygonEdge(rawAbs, polyAbs);
      if (!nearest) return clampAbs(rawAbs);
      const outMargin = 2.6;
      const shifted = clampAbs({
        x: nearest.projectedOnEdge.x + nearest.edge.outwardNormal.x * outMargin,
        y: nearest.projectedOnEdge.y + nearest.edge.outwardNormal.y * outMargin,
      });
      return isPointInPolygon(shifted, polyAbs)
        ? clampAbs({
            x: nearest.projectedOnEdge.x + nearest.edge.outwardNormal.x * (outMargin + 1.8),
            y: nearest.projectedOnEdge.y + nearest.edge.outwardNormal.y * (outMargin + 1.8),
          })
        : shifted;
    });
  });
  const ringEdgeIndexByMod: number[][] = ringBaseOutsideByMod.map((slots, m) => {
    const polyAbs = modulePolysAbs[m];
    return slots.map((pt, i) => findNearestPolygonEdge(pt, polyAbs)?.edgeIndex ?? i % Math.max(1, polyAbs.length));
  });
  const jokerEdgeIndexByMod: number[][] = states.map(() => []);
  const allExteriorIds = new Set<string>();
  states.forEach((st) => {
    if (!spec.allInsideBox && !spec.onVertices) {
      st.ring.forEach((id) => allExteriorIds.add(id));
    }
    st.jokers.forEach((id) => allExteriorIds.add(id));
  });

  let prevPositions: Map<string, Vec> | null = null;
  const prevModuleHolderIds: string[] = [];

  for (let k = 0; k < circuitFrames; k++) {
    // 1. Advance holder (pass) and apply role swaps for k >= 1
    if (k >= 1) {
      states.forEach((st, m) => {
        const g = st.geom;
        const prev = st.holder;
        const passerSlot = prev.kind === 'ring' ? prev.i : lastPasserSlot[m];
        let next: { kind: 'ring' | 'joker' | 'inside_joker'; i: number };

        if (spec.insideJokers > 0 && k % 2 === 1 && prev.kind === 'ring') {
          next = { kind: 'inside_joker', i: Math.floor(k / 2) % spec.insideJokers };
        } else if (prev.kind === 'inside_joker') {
          next = { kind: 'ring', i: (passerSlot + 2) % spec.outer };
        } else if (spec.jokers > 0 && k % 3 === 0) {
          next = { kind: 'joker', i: (k / 3 - 1) % spec.jokers };
        } else if (prev.kind === 'joker') {
          next = {
            kind: 'ring',
            i: (nearestRingSlot(g, g.jokerBases[prev.i].mid) + 1) % spec.outer,
          };
        } else {
          const step = k % 2 === 0 ? 2 : 1;
          let candidate = (prev.i + step) % spec.outer;
          if (candidate === prev.i) candidate = (prev.i + 1) % spec.outer;
          next = { kind: 'ring', i: candidate };
        }

        if (spec.swapRule && spec.jokers > 0) {
          const jokerIdx = next.kind === 'joker' ? next.i : (k - 1) % spec.jokers;
          const outgoing = st.ring[passerSlot];
          st.ring[passerSlot] = st.jokers[jokerIdx];
          st.jokers[jokerIdx] = outgoing;
          if (next.kind === 'joker') {
            next = { kind: 'ring', i: passerSlot };
          }
        }

        lastPasserSlot[m] = prev.kind === 'ring' ? prev.i : passerSlot;
        st.holder = next;
      });

      if (spec.pressureRotation && spec.modules === 1 && k === rotationFrame) {
        const st = states[0];
        const slot = lastPasserSlot[0];
        const outgoing = st.ring[slot];
        st.ring[slot] = presserGroups[0][0];
        presserGroups[0][0] = outgoing;
        if (st.holder.kind === 'ring' && st.holder.i === slot && st.ring.length > 1) {
          st.holder = { kind: 'ring', i: (slot + 1) % st.ring.length };
        }
      }
    }

    // 2. Ring, inside joker, pressers & exterior amplitude jokers with strict polygon geometry
    const positions = new Map<string, Vec>();
    const ballsRel: Vec[] = [];
    const ballsAbs: Vec[] = [];
    const moduleHolderIds: string[] = [];

    states.forEach((st, m) => {
      const g = st.geom;
      const ringBases = ringBaseOutsideByMod[m];
      const polyAbsForRing = modulePolysAbs[m];

      // Priority override: when "todos los jugadores dentro del cuadro" is requested, place Team A
      // strictly INSIDE the polygon alongside Team B instead of outside the perimeter edges.
      st.ring.forEach((id, i) => {
        if (spec.allInsideBox) {
          const ang = (2 * Math.PI * i) / Math.max(1, st.ring.length) + Math.PI / 4;
          const baseRel: Vec = {
            x: Math.cos(ang) * g.inradiusM * 0.56,
            y: Math.sin(ang) * g.inradiusM * 0.56,
          };
          const driftRel: Vec =
            k === 0
              ? baseRel
              : {
                  x: baseRel.x + (k % 2 === 0 ? -0.5 : 0.5) * (i % 2 === 0 ? 1 : -1),
                  y: baseRel.y + (k % 3 === 1 ? 0.5 : -0.4) * (i % 2 === 0 ? -1 : 1),
                };
          positions.set(id, toAbs(g, driftRel));
          return;
        }
        if (spec.onVertices) {
          positions.set(id, clampAbs(toAbs(g, g.ringSlots[i])));
          return;
        }
        // Start from previous exterior position (or clean exterior edge base on k=0).
        // Never reuse a previous INTERIOR coordinate (e.g. after a presser/ring role swap!).
        const basePos = ringBases[i] ?? clampAbs(toAbs(g, g.ringSlots[i]));
        const rawPrevPos = !spec.swapRule ? prevPositions?.get(id) : undefined;
        const prevPos =
          rawPrevPos && (polyAbsForRing.length < 3 || !isPointInPolygon(rawPrevPos, polyAbsForRing))
            ? rawPrevPos
            : undefined;
        positions.set(id, clampAbs(prevPos ?? basePos));
      });

      // Interior neutral jokers ("adentro" / "interno" / "dentro del rondo") start strictly inside polygon
      st.insideJokers.forEach((id, j) => {
        if (st.insideJokers.length === 1) {
          const drift =
            k === 0
              ? { x: 0, y: 0 }
              : {
                  x: Math.cos(k * 0.9) * g.inradiusM * 0.14,
                  y: Math.sin(k * 0.9) * g.inradiusM * 0.14,
                };
          positions.set(id, toAbs(g, drift));
        } else {
          const ang = (2 * Math.PI * j) / st.insideJokers.length + k * 0.35;
          positions.set(
            id,
            toAbs(g, {
              x: Math.cos(ang) * g.inradiusM * 0.28,
              y: Math.sin(ang) * g.inradiusM * 0.28,
            })
          );
        }
      });

      const holderId =
        st.holder.kind === 'ring'
          ? st.ring[st.holder.i]
          : st.holder.kind === 'joker'
            ? st.jokers[st.holder.i]
            : st.insideJokers[st.holder.i];
      moduleHolderIds[m] = holderId;

      const prelimRefRel =
        st.holder.kind === 'ring'
          ? g.ringSlots[st.holder.i]
          : st.holder.kind === 'joker'
            ? g.jokerBases[st.holder.i]?.mid ?? { x: 0, y: 0 }
            : { x: 0, y: 0 };
      const prelimHolderAbs = positions.get(holderId) ?? toAbs(g, prelimRefRel);
      ballsRel.push({
        x: (prelimHolderAbs.x - g.center.x) * mx,
        y: (prelimHolderAbs.y - g.center.y) * my,
      });
    });

    // 3. Pressers: centered inside the figure, basculating toward the ball / passing lane
    const activePressersByModule: string[][] = geoms.map(() => []);
    presserGroups.forEach((group, origin) => {
      const rotated = spec.pressureRotation && spec.modules >= 2 && k >= rotationFrame;
      const hostIdx = rotated ? (origin + 1) % spec.modules : origin;
      const host = states[hostIdx];
      const hg = host.geom;
      const ball = ballsRel[hostIdx];
      const holderRingIdx = host.holder.kind === 'ring' ? host.holder.i : 0;
      group.forEach((id, j) => {
        activePressersByModule[hostIdx].push(id);
        const base = hg.presserBases[j] ?? { x: 0, y: 0 };
        const coverSlot =
          hg.ringSlots[(holderRingIdx + (j === 1 ? 2 : j + 1)) % Math.max(1, spec.outer)] ??
          hg.ringSlots[0];
        const target =
          k === 0
            ? base
            : j === 0
              ? vLerp(base, ball, 0.38)
              : vLerp(base, coverSlot, 0.24);
        const maxR = hg.inradiusM * 0.78;
        const len = vLen(target);
        const bounded = len > maxR ? vScale(target, maxR / len) : target;
        positions.set(id, toAbs(hg, bounded));
      });
    });

    // 3b. Enforce strict interior polygon bounds & >= MIN_PLAYER_SEPARATION for all interior players
    states.forEach((st, m) => {
      const polyAbs = modulePolysAbs[m];
      const moduleCones = moduleConesByMod[m];
      const interiorIds = spec.allInsideBox
        ? [...st.ring, ...st.insideJokers, ...activePressersByModule[m]]
        : [...st.insideJokers, ...activePressersByModule[m]];
      if (interiorIds.length > 0 && polyAbs.length >= 3) {
        const perimeterObstacles = spec.allInsideBox
          ? []
          : st.ring
              .map((id) => positions.get(id))
              .filter((p): p is Vec => Boolean(p));
        resolveInteriorPolygonPositions(
          interiorIds,
          positions,
          polyAbs,
          perimeterObstacles,
          MIN_PLAYER_SEPARATION,
          spec.allInsideBox ? 2.8 : 2.6
        );
      }

      // 3c. Exterior jokers base placement (clear of cones & perimeter players):
      if (st.jokers.length > 0) {
        if (spec.jokersOnEdgeMidpoints) {
          const midpointSlots = computeExteriorEdgeMidpointSlots(
            polyAbs,
            st.jokers.length,
            options.surface,
            undefined,
            moduleCones
          );
          st.jokers.forEach((id, j) => {
            const baseSlot = clampAbs(
              midpointSlots[j] ?? toAbs(st.geom, st.geom.jokerBases[j]?.base ?? { x: 0, y: 0 })
            );
            const prevJ = k > 0 && !spec.swapRule ? prevPositions?.get(id) : undefined;
            positions.set(id, clampAbs(prevJ ?? baseSlot));
            if (k === 0) {
              jokerEdgeIndexByMod[m][j] =
                findNearestPolygonEdge(baseSlot, polyAbs)?.edgeIndex ?? j % Math.max(1, polyAbs.length);
            }
          });

          if (!spec.allInsideBox && k === 0) {
            st.ring.forEach((ringId) => {
              const rp = positions.get(ringId);
              if (!rp) return;
              const clashesWithJoker = st.jokers.some((jId) => {
                const jp = positions.get(jId);
                return jp ? Math.hypot(jp.x - rp.x, jp.y - rp.y) < 6.4 : false;
              });
              if (clashesWithJoker) {
                positions.set(ringId, projectPointStrictlyInsidePolygon(rp, polyAbs, 2.8));
              }
            });
          }
        } else {
          const existingForExt: Array<{ x: number; y: number; equipo: PitchTeamId }> = [];
          st.ring.forEach((id) => {
            const p = positions.get(id);
            const meta = metas.get(id);
            if (p) existingForExt.push({ x: p.x, y: p.y, equipo: meta?.equipo ?? 'A' });
          });
          [...st.insideJokers, ...activePressersByModule[m]].forEach((id) => {
            const p = positions.get(id);
            const meta = metas.get(id);
            if (p) existingForExt.push({ x: p.x, y: p.y, equipo: meta?.equipo ?? 'B' });
          });

          const cleanSlots = computeCleanExteriorAmplitudeSlots(
            polyAbs,
            st.jokers.length,
            existingForExt,
            options.surface,
            {
              preferredSides: spec.jokerSides,
              amplitudeMode: Boolean(spec.jokerAmplitude || st.jokers.length === 2),
              equipment: moduleCones,
            }
          );

          if (!spec.allInsideBox && st.jokers.length === 2 && polyAbs.length >= 3 && k === 0) {
            const pMinY = Math.min(...polyAbs.map((v) => v.y));
            const pMaxY = Math.max(...polyAbs.map((v) => v.y));
            st.ring.forEach((ringId) => {
              const rp = positions.get(ringId);
              if (!rp) return;
              const blocking = cleanSlots.find(
                (slot) =>
                  Math.hypot(slot.x - rp.x, slot.y - rp.y) < 7.2 ||
                  (Math.abs(slot.x - rp.x) < 9.5 && Math.abs(slot.y - rp.y) < 3.4)
              );
              if (blocking) {
                const shiftSign = rp.x < st.geom.center.x ? -1 : 1;
                const nudgedY = clampNum(
                  rp.y + shiftSign * 6.4,
                  pMinY + 2.2,
                  pMaxY - 2.2
                );
                positions.set(ringId, { x: rp.x, y: nudgedY });
              }
            });
          }

          st.jokers.forEach((id, j) => {
            const baseSlot = clampAbs(
              cleanSlots[j] ?? toAbs(st.geom, st.geom.jokerBases[j]?.base ?? { x: 0, y: 0 })
            );
            const prevJ = k > 0 && !spec.swapRule ? prevPositions?.get(id) : undefined;
            positions.set(id, clampAbs(prevJ ?? baseSlot));
            if (k === 0) {
              jokerEdgeIndexByMod[m][j] =
                findNearestPolygonEdge(baseSlot, polyAbs)?.edgeIndex ?? j % Math.max(1, polyAbs.length);
            }
          });
        }
      }

      // 3d. Realistic lateral exterior desmarque + defender-free passing lanes (k >= 1):
      // Applies to EVERY exterior support (regular perimeter players AND exterior jokers!).
      // Filtered passes BETWEEN two defenders are allowed; passes directly OVER a defender's body
      // are forbidden -> connect to free amplitude support (C1/C2) OR slide receiver parallel
      // between cones A and B to receive in their unmarked destination!
      if (k >= 1 && prevPositions && prevModuleHolderIds[m] && polyAbs.length >= 3) {
        const prevHolderId = prevModuleHolderIds[m];
        const passerPos = prevPositions.get(prevHolderId) ?? toAbs(st.geom, { x: 0, y: 0 });
        const defenders: Vec[] = activePressersByModule[m]
          .map((id) => positions.get(id))
          .filter((p): p is Vec => Boolean(p));

        const getOtherPositions = (excludeId: string): Vec[] => {
          const out: Vec[] = [];
          positions.forEach((pt, pid) => {
            if (pid !== excludeId) out.push(pt);
          });
          return out;
        };

        const edgeIdxForId = (pid: string): number | undefined => {
          const rIdx = st.ring.indexOf(pid);
          if (rIdx >= 0) return ringEdgeIndexByMod[m][rIdx];
          const jIdx = st.jokers.indexOf(pid);
          if (jIdx >= 0) return jokerEdgeIndexByMod[m][jIdx];
          return undefined;
        };

        const isExteriorSupport = (pid: string): boolean => {
          if (st.jokers.includes(pid)) return true;
          if (!spec.allInsideBox && !spec.onVertices && st.ring.includes(pid)) {
            const p = positions.get(pid);
            return p ? !isPointInPolygon(p, polyAbs) : true;
          }
          return false;
        };

        const resolveExteriorSlideFor = (
          pid: string,
          refPos: Vec,
          encourage: boolean,
          preferSign: number
        ) => {
          const curPt = positions.get(pid) ?? toAbs(st.geom, { x: 0, y: 0 });
          const isJoker = st.jokers.includes(pid);
          return computeParallelExteriorSlide(curPt, refPos, defenders, polyAbs, options.surface, {
            equipment: moduleCones,
            otherPlayers: getOtherPositions(pid),
            minOutwardMargin: isJoker ? 3.8 : 2.5,
            edgeIndexOverride: edgeIdxForId(pid),
            encourageActiveSupport: encourage,
            preferSign,
          });
        };

        let activeHolderId = moduleHolderIds[m];
        let passClean = false;

        if (isExteriorSupport(activeHolderId)) {
          const slide = resolveExteriorSlideFor(
            activeHolderId,
            passerPos,
            true,
            k % 2 === 0 ? 1 : -1
          );
          positions.set(activeHolderId, clampAbs(slide.pt));
          passClean = slide.cleanLine;
        } else {
          const targetPt = positions.get(activeHolderId) ?? toAbs(st.geom, { x: 0, y: 0 });
          passClean = !evaluatePassLineAgainstDefenders(passerPos, targetPt, defenders).blocked;
        }

        // If planned pass is blocked by a defender's body:
        // (1) Try connecting to a free exterior amplitude joker (C1/C2) first,
        // (2) Otherwise slide an exterior teammate parallel between their cones to open a clean line!
        if (!passClean) {
          let redirected = false;
          for (let jIdx = 0; jIdx < st.jokers.length; jIdx++) {
            const jId = st.jokers[jIdx];
            if (jId === prevHolderId) continue;
            const slide = resolveExteriorSlideFor(jId, passerPos, true, jIdx % 2 === 0 ? 1 : -1);
            if (slide.cleanLine) {
              positions.set(jId, clampAbs(slide.pt));
              activeHolderId = jId;
              moduleHolderIds[m] = jId;
              st.holder = { kind: 'joker', i: jIdx };
              redirected = true;
              break;
            }
          }
          if (!redirected && !spec.allInsideBox && !spec.onVertices) {
            let bestRingIdx = -1;
            let bestSlide: ReturnType<typeof computeParallelExteriorSlide> | null = null;
            for (let rIdx = 0; rIdx < st.ring.length; rIdx++) {
              const rId = st.ring[rIdx];
              if (rId === prevHolderId || !isExteriorSupport(rId)) continue;
              const slide = resolveExteriorSlideFor(
                rId,
                passerPos,
                true,
                (k + rIdx) % 2 === 0 ? 1 : -1
              );
              if (
                slide.cleanLine &&
                (!bestSlide || slide.minDefenderDistPx > bestSlide.minDefenderDistPx)
              ) {
                bestRingIdx = rIdx;
                bestSlide = slide;
              }
            }
            if (bestRingIdx >= 0 && bestSlide) {
              const chosenId = st.ring[bestRingIdx];
              positions.set(chosenId, clampAbs(bestSlide.pt));
              activeHolderId = chosenId;
              moduleHolderIds[m] = chosenId;
              st.holder = { kind: 'ring', i: bestRingIdx };
            }
          }
        }

        // All other non-holder exterior supports (regular players AND exterior jokers) slide
        // parallel along their cone edge A->B to offer clean passing lines (never nailed static!)
        const activeBallRef = positions.get(activeHolderId) ?? passerPos;
        const otherExteriorIds = [
          ...(!spec.allInsideBox && !spec.onVertices ? st.ring : []),
          ...st.jokers,
        ];
        otherExteriorIds.forEach((eid, idx) => {
          if (eid === activeHolderId || eid === prevHolderId) return;
          if (!isExteriorSupport(eid)) return;
          const slide = resolveExteriorSlideFor(
            eid,
            activeBallRef,
            true,
            (k + idx) % 2 === 0 ? 1 : -1
          );
          positions.set(eid, clampAbs(slide.pt));
        });
      }

      // Re-anchor ball to FINAL post-separation, post-desmarque holder coordinates
      const finalHolderPos =
        positions.get(moduleHolderIds[m]) ?? toAbs(st.geom, { x: 0, y: 0 });
      ballsAbs.push({ ...finalHolderPos });
    });

    snapshots.push({ players: positions, balls: ballsAbs });
    prevPositions = positions;
    moduleHolderIds.forEach((hid, idx) => {
      prevModuleHolderIds[idx] = hid;
    });
  }

  // 4. Transition to finalization: break-run toward goal after completing the circuit
  if (goalX !== null) {
    const last = snapshots[snapshots.length - 1];

    const runIds = states.map((st) => {
      let bestId = st.ring[0];
      let bestScore = -Infinity;
      st.ring.forEach((id) => {
        const p = last.players.get(id);
        if (!p) return;
        const score = (p.x - st.geom.center.x) * dir;
        if (score > bestScore) {
          bestScore = score;
          bestId = id;
        }
      });
      return bestId;
    });

    const advance = (src: Snapshot, units: number, runnerX: (m: number) => number): Snapshot => {
      const players = new Map<string, Vec>();
      src.players.forEach((p, id) => {
        const meta = metas.get(id);
        const step = meta?.equipo === pressingTeam ? units * 0.5 : units;
        players.set(id, clampAbs({ x: p.x + dir * step, y: p.y }));
      });
      runIds.forEach((id, m) => {
        const y = clampNum(
          50 + (m - (spec.modules - 1) / 2) * 7,
          options.surface.minY,
          options.surface.maxY
        );
        players.set(id, clampAbs({ x: runnerX(m), y }));
      });
      return { players, balls: src.balls.map((b) => ({ ...b })) };
    };

    const runFrame = advance(last, 6, () => goalX - dir * 22);
    snapshots.push(runFrame);

    const passFrame: Snapshot = {
      players: new Map(runFrame.players),
      balls: runIds.map((id) => ({ ...(runFrame.players.get(id) as Vec) })),
    };
    snapshots.push(passFrame);

    const shotPlayers = new Map(passFrame.players);
    runIds.forEach((id) => {
      const cur = shotPlayers.get(id) as Vec;
      shotPlayers.set(id, clampAbs({ x: goalX - dir * 14, y: cur.y }));
    });
    snapshots.push({
      players: shotPlayers,
      balls: runIds.map((id, m) => {
        const runnerPos = shotPlayers.get(id) as Vec;
        return m === 0
          ? clampAbs({ x: goalX - dir * 1, y: clampNum(runnerPos.y + 2, 46, 54) })
          : { ...runnerPos };
      }),
    });
  }

  // 5. Static figures (polygon zones, cones strictly at vertices, labels)
  const polygonAbs = geoms.map((g) => g.vertices.map((v) => toAbs(g, v)));
  const buildZones = (frameIdx: number): PitchZone[] =>
    polygonAbs.map((pts, m) => makeZoneFromPoints(`ai-rondo-zone-${frameIdx}-${m}`, pts, '#facc15', 0.08));

  const buildLabels = (frameIdx: number): PitchTextAnnotation[] =>
    spec.modules > 1
      ? geoms.map((g, m) => ({
          id: `ai-rondo-label-${frameIdx}-${m}`,
          text: `Rondo ${m + 1}`,
          x: Number(
            clampNum(g.center.x, options.surface.minX + 4, options.surface.maxX - 4).toFixed(2)
          ),
          y: Number(
            clampNum(
              g.center.y - (g.radiusM + g.sideM * 0.7) / my,
              options.surface.minY + 2,
              options.surface.maxY - 2
            ).toFixed(2)
          ),
          color: '#fde68a',
          fontSize: 12,
        }))
      : [];

  const equipment: PitchEquipment[] = [];
  polygonAbs.forEach((pts, m) => {
    pts.forEach((p, v) => {
      equipment.push({
        id: `ai-rondo-cone-${m}-${v}`,
        tipo: 'cono',
        x: Number(p.x.toFixed(2)),
        y: Number(p.y.toFixed(2)),
        color: '#f97316',
        rotation: 0,
        scale: 0.8,
      });
    });
  });

  const frames: AnimationFrame[] = snapshots.map((snap, k) => {
    const jugadores: PitchPlayer[] = orderedIds.map((id) => {
      const meta = metas.get(id) as PlayerMeta;
      const pos = clampAbs(snap.players.get(id) ?? { x: 50, y: 50 });
      return {
        id,
        dorsal: meta.dorsal,
        nombre: formatTeamPlayerName(meta.equipo, meta.dorsal),
        equipo: meta.equipo,
        ...(meta.customColor ? { customColor: meta.customColor } : {}),
        ...(meta.customTextColor ? { customTextColor: meta.customTextColor } : {}),
        ...(meta.sigla ? { sigla: meta.sigla } : {}),
        x: Number(pos.x.toFixed(2)),
        y: Number(pos.y.toFixed(2)),
      };
    });
    const pelotas: PitchBall[] = snap.balls.map((b, m) => ({
      id: `ai-ball-${m}`,
      x: Number(clampAbs(b).x.toFixed(2)),
      y: Number(clampAbs(b).y.toFixed(2)),
    }));
    return {
      id: `ai-frame-${k}`,
      paso: k + 1,
      jugadores,
      pelotas,
      flechas: buildPassArrowsFromSnapshots(snapshots, k, clampAbs, allExteriorIds),
      zonas: buildZones(k),
      textos: buildLabels(k),
    };
  });

  const sideLabel = geoms.length > 0 ? geoms[0].sideM.toFixed(1) : '0';
  const shapeLabel: Record<RondoShape, string> = {
    square: 'cuadrado',
    rectangle: 'rectángulo',
    diamond: 'rombo',
    triangle: 'triángulo',
    pentagon: 'pentágono',
    hexagon: 'hexágono',
    circle: 'círculo',
  };
  const totalJokers = spec.jokers + spec.insideJokers;
  const summary =
    `${spec.modules} rondo${spec.modules > 1 ? 's' : ''} ${spec.outer}v${spec.inner}` +
    `${totalJokers > 0 ? ` + ${totalJokers} ${totalJokers > 1 ? 'comodines' : 'comodín'}` : ''}` +
    ` (${shapeLabel[spec.shape]}, lado ${sideLabel} m)`;

  return applyRondoSpecRefinements({ frames, equipment, summary }, spec, options);
}
