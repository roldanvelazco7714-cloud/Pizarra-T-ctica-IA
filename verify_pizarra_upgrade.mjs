import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  BASE_TACTICAL_SYSTEMS,
  DEFAULT_SQUAD,
  INITIAL_BOARD_STATE,
} from './src/data/defaultData.ts';
import {
  applySystemToTeam,
  getMediaPenaltyBoxBounds,
  parseFormationString,
  shouldMirrorFormation,
} from './src/utils/formations.ts';
import {
  createPristineBoardState,
  removeTeamFromBoardState,
  restoreTeamToBoardState,
  toggleShowPlayerNamesInState,
} from './src/engine/animationEngine.ts';
import { sanitizeBoardState } from './src/engine/polygonValidation.ts';
import { getPitchOverlayGeometry } from './src/utils/pitchOverlays.ts';
import { getTriangleVertices } from './src/utils/drawingGeometry.ts';
import {
  TACTICAL_FIVE_LANES,
  compileAiScenarioToBoardState,
  getTacticalLaneForY,
  sanitizeAiPlayerName,
} from './src/engine/aiScenarioMapper.ts';
import {
  GEMINI_FAST_MODEL_ID,
  GEMINI_VISION_MODEL_ID,
  buildAiGeneratePayload,
  resolveClientAiModel,
} from './src/services/geminiService.ts';
import {
  LONG_VIDEO_DURATION_THRESHOLD_SEC,
  LONG_VIDEO_EQUIDISTANT_FRAMES,
  buildEquidistantTimestamps,
  selectDynamicKeyframeIndices,
} from './src/utils/videoKeyframeExtractor.ts';

const require = createRequire(import.meta.url);
const apiGenerateHandler = require('./api/ai/generate.js');

function sortRightToLeft(players, mirrored) {
  return players
    .slice()
    .sort((a, b) => (mirrored ? a.y - b.y : b.y - a.y));
}

function advanceAlongAttack(p, mirrored) {
  return mirrored ? 100 - p.x : p.x;
}

console.log('1. Validando geometría en Media Cancha (media y media_carriles) + Invertir campo...');
const halfModes = ['media', 'media_carriles'];
const customFreeSchemes = ['1-3-4-2-1', '1-4-2-2-2', '1-3-4-3', '1-4-3-1-2', '1-2-3-3'];

for (const mode of halfModes) {
  for (const team of ['A', 'B']) {
    for (const sys of BASE_TACTICAL_SYSTEMS) {
      const normal = applySystemToTeam(sys, team, DEFAULT_SQUAD, mode, false, 'ARG');
      const flipped = applySystemToTeam(sys, team, DEFAULT_SQUAD, mode, true, 'ARG');
      const normalBounds = getMediaPenaltyBoxBounds(false);
      const flippedBounds = getMediaPenaltyBoxBounds(true);

      const gkNormal = normal.find((p) => p.dorsal === 1);
      assert.ok(gkNormal, `Falta arquero en ${sys.esquema} (${mode}, normal)`);
      assert.ok(
        gkNormal.x >= 85.5 && gkNormal.x <= normalBounds.goalLineX,
        `Arquero fuera de área chica en ${sys.esquema} (${mode}, normal): x=${gkNormal.x}`
      );

      for (const p of normal) {
        if (p.dorsal === 1) continue;
        assert.ok(
          p.x < normalBounds.frontLineX && p.x >= 14.0,
          `Jugador dorsal ${p.dorsal} dentro de área grande o fuera de aire en ${sys.esquema} (${mode}, normal): x=${p.x}`
        );
      }

      const gkFlipped = flipped.find((p) => p.dorsal === 1);
      assert.ok(gkFlipped, `Falta arquero en ${sys.esquema} (${mode}, flipped)`);
      assert.ok(
        gkFlipped.x >= flippedBounds.goalLineX && gkFlipped.x <= 14.5,
        `Arquero fuera de área chica en ${sys.esquema} (${mode}, flipped): x=${gkFlipped.x}`
      );

      for (const p of flipped) {
        if (p.dorsal === 1) continue;
        assert.ok(
          p.x > flippedBounds.frontLineX && p.x <= 86.0,
          `Jugador dorsal ${p.dorsal} dentro de área grande o fuera de aire en ${sys.esquema} (${mode}, flipped): x=${p.x}`
        );
      }

      assert.equal(normal.length, flipped.length);
      for (let i = 0; i < normal.length; i++) {
        assert.ok(
          Math.abs(normal[i].x + flipped[i].x - 100) <= 0.2,
          `Espejado asimétrico en ${sys.esquema} (${mode}): ${normal[i].x} + ${flipped[i].x}`
        );
      }
    }

    for (const scheme of customFreeSchemes) {
      const normalSlots = parseFormationString(scheme, mode, {
        isPitchFlipped: false,
        team,
        numberingStyle: 'ARG',
      });
      const flippedSlots = parseFormationString(scheme, mode, {
        isPitchFlipped: true,
        team,
        numberingStyle: 'ARG',
      });
      assert.ok(normalSlots.length > 0, `Esquema libre vacío: ${scheme}`);
      for (const s of normalSlots) {
        if (s.dorsal === 1) {
          assert.ok(s.x >= 85.5 && s.x <= 95.5);
        } else {
          assert.ok(
            s.x < 68.0 && s.x >= 14.0,
            `Creador Libre ${scheme} dentro de área grande (${mode}, normal): dorsal ${s.dorsal} x=${s.x}`
          );
        }
      }
      for (const s of flippedSlots) {
        if (s.dorsal === 1) {
          assert.ok(s.x >= 4.5 && s.x <= 14.5);
        } else {
          assert.ok(
            s.x > 32.0 && s.x <= 86.0,
            `Creador Libre ${scheme} dentro de área grande (${mode}, flipped): dorsal ${s.dorsal} x=${s.x}`
          );
        }
      }
    }
  }
}

console.log('2. Validando Numeración Clásica Argentina (ARG) y extensibilidad ESP...');
const allSchemesToCheck = [
  ...BASE_TACTICAL_SYSTEMS.map((s) => ({ esquema: s.esquema, mod: s.modalidad })),
  ...customFreeSchemes.map((esquema) => ({ esquema, mod: 'custom' })),
];

for (const { esquema, mod } of allSchemesToCheck) {
  const slots = parseFormationString(esquema, mod === 'f9' ? 'f9' : 'f11', {
    systemModalidad: mod,
    numberingStyle: 'ARG',
  });
  const dorsals = slots.map((s) => s.dorsal);
  assert.equal(
    new Set(dorsals).size,
    dorsals.length,
    `Dorsales duplicados en ${esquema}: ${dorsals.join(',')}`
  );
}

const f11Def4Schemes = ['1-4-3-3', '1-4-4-2', '1-4-2-3-1', '1-4-1-4-1', '1-4-2-2-2'];
for (const scheme of f11Def4Schemes) {
  const slots = parseFormationString(scheme, 'f11', { systemModalidad: 'f11', numberingStyle: 'ARG' });
  const defLine = sortRightToLeft(slots.slice(1, 5), false).map((s) => s.dorsal);
  assert.deepEqual(defLine, [4, 2, 6, 3], `Defensa de 4 incorrecta en ${scheme}: ${defLine}`);
}

const f11Def3Schemes = ['1-3-5-2', '1-3-4-2-1', '1-3-4-3'];
for (const scheme of f11Def3Schemes) {
  const slots = parseFormationString(scheme, 'f11', { systemModalidad: 'f11', numberingStyle: 'ARG' });
  const defLine = sortRightToLeft(slots.slice(1, 4), false).map((s) => s.dorsal);
  assert.deepEqual(defLine, [4, 2, 6], `Defensa de 3 F11 incorrecta en ${scheme}: ${defLine}`);
}

const s1532 = parseFormationString('1-5-3-2', 'f11', { systemModalidad: 'f11', numberingStyle: 'ARG' });
assert.deepEqual(
  sortRightToLeft(s1532.slice(1, 6), false).map((s) => s.dorsal),
  [8, 4, 2, 6, 3],
  'Defensa de 5 F11 incorrecta en 1-5-3-2'
);

const f9Def3Schemes = ['1-3-3-2', '1-3-2-3', '1-3-4-1'];
for (const scheme of f9Def3Schemes) {
  const slots = parseFormationString(scheme, 'f9', { systemModalidad: 'f9', numberingStyle: 'ARG' });
  const defLine = sortRightToLeft(slots.slice(1, 4), false).map((s) => s.dorsal);
  assert.deepEqual(defLine, [4, 2, 3], `Defensa de 3 F9 incorrecta en ${scheme}: ${defLine}`);
}

// Specific midfield & attack ARG assertions
const p1433 = parseFormationString('1-4-3-3', 'f11', { systemModalidad: 'f11', numberingStyle: 'ARG' });
assert.deepEqual(sortRightToLeft(p1433.slice(5, 8), false).map((s) => s.dorsal), [8, 5, 10]);
assert.deepEqual(sortRightToLeft(p1433.slice(8, 11), false).map((s) => s.dorsal), [7, 9, 11]);

const p14231 = parseFormationString('1-4-2-3-1', 'f11', { systemModalidad: 'f11', numberingStyle: 'ARG' });
assert.deepEqual(sortRightToLeft(p14231.slice(5, 7), false).map((s) => s.dorsal), [5, 8]);
assert.deepEqual(sortRightToLeft(p14231.slice(7, 10), false).map((s) => s.dorsal), [7, 10, 11]);
assert.deepEqual(p14231.slice(10, 11).map((s) => s.dorsal), [9]);

const p14141 = parseFormationString('1-4-1-4-1', 'f11', { systemModalidad: 'f11', numberingStyle: 'ARG' });
assert.deepEqual(p14141.slice(5, 6).map((s) => s.dorsal), [5]);
assert.deepEqual(sortRightToLeft(p14141.slice(6, 10), false).map((s) => s.dorsal), [7, 8, 10, 11]);
assert.deepEqual(p14141.slice(10, 11).map((s) => s.dorsal), [9]);

// Squad dorsal preservation for both Team A and Team B
const sys1433 = BASE_TACTICAL_SYSTEMS.find((s) => s.esquema === '1-4-3-3');
assert.ok(sys1433);
for (const team of ['A', 'B']) {
  const placed = applySystemToTeam(sys1433, team, DEFAULT_SQUAD, 'f11', false, 'ARG');
  const mirrored = shouldMirrorFormation('f11', team, false);
  const defOrder = sortRightToLeft(placed.slice(1, 5), mirrored).map((p) => p.dorsal);
  assert.deepEqual(defOrder, [4, 2, 6, 3], `applySystemToTeam equipo ${team} alteró dorsales defensivos`);
}

// ESP extensibility check
const esp1433 = parseFormationString('1-4-3-3', 'f11', { systemModalidad: 'f11', numberingStyle: 'ESP' });
assert.deepEqual(sortRightToLeft(esp1433.slice(1, 5), false).map((s) => s.dorsal), [2, 4, 5, 3]);

console.log('3. Validando escalonamiento orgánico (cero filas rectas)...');
for (const mode of ['f11', 'media']) {
  const s433 = parseFormationString('1-4-3-3', mode, { isPitchFlipped: mode === 'media', numberingStyle: 'ARG' });
  const d4 = s433.find((p) => p.dorsal === 4);
  const d2 = s433.find((p) => p.dorsal === 2);
  const d6 = s433.find((p) => p.dorsal === 6);
  const d3 = s433.find((p) => p.dorsal === 3);
  const diff4 = Number((d4.x - d2.x).toFixed(2));
  const diff3 = Number((d3.x - d6.x).toFixed(2));
  assert.ok(diff4 >= 3 && diff4 <= 5, `Lateral 4 mal escalonado en ${mode}: +${diff4}%`);
  assert.ok(diff3 >= 3 && diff3 <= 5, `Lateral 3 mal escalonado en ${mode}: +${diff3}%`);

  const m5 = s433.find((p) => p.dorsal === 5);
  const m8 = s433.find((p) => p.dorsal === 8);
  const m10 = s433.find((p) => p.dorsal === 10);
  assert.ok(m5.x < m8.x && m5.x < m10.x, `Mediocampo 5-8-10 no forma triángulo en ${mode}`);

  const f7 = s433.find((p) => p.dorsal === 7);
  const f9 = s433.find((p) => p.dorsal === 9);
  const f11 = s433.find((p) => p.dorsal === 11);
  assert.ok(f9.x > f7.x && f9.x > f11.x, `Delantera 7-9-11 sin escalonamiento en ${mode}`);

  const s352 = parseFormationString('1-3-5-2', mode, { isPitchFlipped: mode === 'media', numberingStyle: 'ARG' });
  const c4 = s352.find((p) => p.dorsal === 4);
  const c2 = s352.find((p) => p.dorsal === 2);
  const c6 = s352.find((p) => p.dorsal === 6);
  assert.ok(c4.x - c2.x >= 2 && c6.x - c2.x >= 2, `Stoppers de línea de 3 sin +2% de escalonamiento en ${mode}`);

  const s4231 = parseFormationString('1-4-2-3-1', mode, { isPitchFlipped: mode === 'media', numberingStyle: 'ARG' });
  const p5 = s4231.find((p) => p.dorsal === 5);
  const p8 = s4231.find((p) => p.dorsal === 8);
  const p10 = s4231.find((p) => p.dorsal === 10);
  const p7 = s4231.find((p) => p.dorsal === 7);
  const p11 = s4231.find((p) => p.dorsal === 11);
  assert.ok(p5.x < p10.x && p8.x < p10.x, `Doble pivote no está detrás del 10 en ${mode}`);
  assert.ok(p5.x !== p8.x, `Doble pivote en fila recta en ${mode}`);
  assert.ok(Math.abs(p7.y - p11.y) >= 60, `Extremos 7 y 11 sin amplitud suficiente en ${mode}`);
}

// Verify attack advancement helper works when mirrored
const sB = applySystemToTeam(sys1433, 'B', DEFAULT_SQUAD, 'f11', false, 'ARG');
const b4 = sB.find((p) => p.dorsal === 4);
const b2 = sB.find((p) => p.dorsal === 2);
assert.ok(advanceAlongAttack(b4, true) - advanceAlongAttack(b2, true) >= 3);

console.log('4. Validando showPlayerNames=false por defecto y Quitar Equipo A/B independiente...');
assert.equal(INITIAL_BOARD_STATE.showPlayerNames, false);
const pristine = createPristineBoardState(INITIAL_BOARD_STATE.teamAppearance, 'f11', 'animation');
assert.equal(pristine.showPlayerNames, false);

const legacyState = { ...INITIAL_BOARD_STATE };
delete legacyState.showPlayerNames;
assert.equal(sanitizeBoardState(legacyState).showPlayerNames, false);

const toggledOn = toggleShowPlayerNamesInState(INITIAL_BOARD_STATE);
assert.equal(toggledOn.showPlayerNames, true);
const toggledOff = toggleShowPlayerNamesInState(toggledOn);
assert.equal(toggledOff.showPlayerNames, false);

const teamAPlayers = applySystemToTeam(sys1433, 'A', DEFAULT_SQUAD, 'f11', false, 'ARG');
const teamBPlayers = applySystemToTeam(sys1433, 'B', DEFAULT_SQUAD, 'f11', false, 'ARG');
const dualTeamBoard = sanitizeBoardState({
  ...INITIAL_BOARD_STATE,
  equipment: [{ id: 'eq-cono-1', tipo: 'cono', x: 50, y: 50, color: '#f97316' }],
  frames: [
    {
      id: 'frame-dual',
      paso: 1,
      jugadores: [...teamAPlayers, ...teamBPlayers],
      pelotas: [{ id: 'ball-1', x: 50, y: 50 }],
      flechas: [{ id: 'arr-1', tipo: 'pase', x1: 20, y1: 50, x2: 40, y2: 50, color: '#ffffff' }],
      zonas: [{ id: 'zn-1', forma: 'rect', x: 30, y: 20, width: 20, height: 30, color: '#4ade80' }],
      textos: [{ id: 'txt-1', text: 'Salida', x: 30, y: 15, color: '#ffffff' }],
    },
  ],
});

const afterRemoveA = removeTeamFromBoardState(dualTeamBoard, 'A');
assert.equal(afterRemoveA.removedPlayers.length, 11);
assert.equal(afterRemoveA.nextState.frames[0].jugadores.filter((p) => p.equipo === 'A').length, 0);
assert.equal(afterRemoveA.nextState.frames[0].jugadores.filter((p) => p.equipo === 'B').length, 11);
assert.equal(afterRemoveA.nextState.equipment.length, 1);
assert.equal(afterRemoveA.nextState.frames[0].pelotas.length, 1);
assert.equal(afterRemoveA.nextState.frames[0].flechas.length, 1);
assert.equal(afterRemoveA.nextState.frames[0].zonas.length, 1);
assert.equal(afterRemoveA.nextState.frames[0].textos?.length, 1);

const restoredA = restoreTeamToBoardState(
  afterRemoveA.nextState,
  afterRemoveA.frameId,
  afterRemoveA.removedPlayers
);
assert.equal(restoredA.frames[0].jugadores.filter((p) => p.equipo === 'A').length, 11);
assert.equal(restoredA.frames[0].jugadores.filter((p) => p.equipo === 'B').length, 11);

const afterRemoveB = removeTeamFromBoardState(restoredA, 'B');
assert.equal(afterRemoveB.removedPlayers.length, 11);
assert.equal(afterRemoveB.nextState.frames[0].jugadores.filter((p) => p.equipo === 'B').length, 0);
assert.equal(afterRemoveB.nextState.frames[0].jugadores.filter((p) => p.equipo === 'A').length, 11);

console.log('5. Validando cero regresiones (5 carriles, 3 zonas, triángulo) y 0 any en src/...');
const overlay = getPitchOverlayGeometry('media_carriles', false, true);
assert.equal(overlay.laneLines.length, 4);
assert.equal(overlay.laneLines[0].x2, 680);
assert.equal(overlay.laneLines[3].x2, 680);
assert.equal(overlay.laneLabels.length, 0);
assert.equal(overlay.thirdLines.length, 2);
assert.deepEqual(
  overlay.thirdLabels.map((l) => l.text),
  ['Zona 1', 'Zona 2', 'Zona 3']
);

const tri = getTriangleVertices(10, 20, 30, 40);
assert.equal(tri.length, 3);

console.log(
  '6. Validando Asistente IA (gemini-3.5-flash, 0 puestos en jugadores, 5 carriles, 12 fotogramas >15s y Libreta DT)...'
);

// 6a. Prohibición absoluta de nombres de puestos tácticos
assert.equal(sanitizeAiPlayerName('Mediocentro', 'A', 5), 'Jugador 5');
assert.equal(sanitizeAiPlayerName('Extremo Der', 'B', 7), 'Rival 7');
assert.equal(apiGenerateHandler.sanitizeAiPlayerLabel('A', 10), 'Jugador 10');
assert.equal(apiGenerateHandler.sanitizeAiPlayerLabel('B', 9), 'Rival 9');

const aiForbiddenScenarioInput = {
  titulo: 'Calco de Drill en 5 Carriles',
  metodologia: {
    objetivoPrincipal: 'Progresión en 5 carriles',
    organizacion: '6v6',
    materiales: ['Conos', 'Pelotas'],
    reglasDeProvocacion: ['Máximo 2 toques'],
    consignasClaves: ['Apoyo y ruptura'],
    duracionSugerida: '15 min',
  },
  escenarios: [
    {
      nombre: 'Secuencia Base',
      descripcion: 'Calco fiel',
      tipoCancha: 'media_carriles',
      materialesEnCancha: [
        { tipo: 'cono', x: 35, y: 30, color: '#f97316' },
        { tipo: 'arco', x: 50, y: 50, color: '#ffffff' },
      ],
      fotogramas: [
        {
          paso: 1,
          timestampSec: 0,
          duracionMs: 900,
          jugadores: [
            { id: 'A5', dorsal: 5, nombre: 'Mediocentro', equipo: 'A', x: 38, y: 50 },
            { id: 'A4', dorsal: 4, nombre: 'Lateral Der', equipo: 'A', x: 40, y: 86 },
            { id: 'A10', dorsal: 10, nombre: 'Enganche', equipo: 'A', x: 58, y: 30 },
            { id: 'B7', dorsal: 7, nombre: 'Extremo', equipo: 'B', x: 66, y: 12 },
            { id: 'B9', dorsal: 9, nombre: 'Delantero', equipo: 'B', x: 75, y: 50 },
            { id: 'B2', dorsal: 2, nombre: 'DFC', equipo: 'B', x: 84, y: 68 },
          ],
          pelotas: [{ x: 38, y: 50 }],
          flechas: [{ tipo: 'pase', x1: 38, y1: 50, x2: 58, y2: 30, color: '#ffffff' }],
        },
      ],
    },
  ],
};

const serverEnforced = apiGenerateHandler.enforceServerConstraints(
  JSON.parse(JSON.stringify(aiForbiddenScenarioInput)),
  { pitchModeActual: 'media_carriles', goalSide: 'right', espacio: 'Media Cancha (5 Carriles)' },
  ['cono', 'plato', 'pelota']
);
const enforcedPlayers = serverEnforced.escenarios[0].fotogramas[0].jugadores;
const rolePattern = /mediocentro|extremo|lateral|enganche|delantero|central|pivote|dfc|arq/i;
for (const jp of enforcedPlayers) {
  const expected = jp.equipo === 'B' ? `Rival ${jp.dorsal}` : `Jugador ${jp.dorsal}`;
  assert.equal(jp.nombre, expected, `Servidor dejó etiqueta no genérica: ${jp.nombre}`);
  assert.equal(rolePattern.test(jp.nombre), false);
}
assert.equal(
  serverEnforced.escenarios[0].materialesEnCancha.some((m) => m.tipo === 'arco'),
  false,
  'Servidor no filtró arco no autorizado'
);

const compiledBoard = compileAiScenarioToBoardState(aiForbiddenScenarioInput.escenarios[0], {
  activePitchMode: 'media_carriles',
  isPitchFlipped: false,
  showPlayerNames: false,
  allowedEquipmentTypes: ['cono', 'plato', 'pelota'],
});
assert.equal(compiledBoard.showPlayerNames, false);
for (const bp of compiledBoard.frames[0].jugadores) {
  const expected = bp.equipo === 'B' ? `Rival ${bp.dorsal}` : `Jugador ${bp.dorsal}`;
  assert.equal(bp.nombre, expected, `aiScenarioMapper dejó nombre de puesto: ${bp.nombre}`);
  assert.equal(rolePattern.test(bp.nombre), false);
}

// 6b. Mapa exacto de los 5 carriles en eje Y
assert.deepEqual(
  TACTICAL_FIVE_LANES.map((l) => [l.id, l.yMin, l.yMax]),
  [
    ['exterior_izq', 4, 18],
    ['interior_izq', 21, 38],
    ['central', 41, 59],
    ['interior_der', 62, 79],
    ['exterior_der', 82, 96],
  ]
);
assert.equal(getTacticalLaneForY(10).id, 'exterior_izq');
assert.equal(getTacticalLaneForY(30).id, 'interior_izq');
assert.equal(getTacticalLaneForY(50).id, 'central');
assert.equal(getTacticalLaneForY(70).id, 'interior_der');
assert.equal(getTacticalLaneForY(90).id, 'exterior_der');

// 6c. Libreta del DT (coachMethodologyRules en payload cliente, prompt servidor y UI)
const testDtRules = '- Ocupar los 5 carriles\n- Perfilamiento orientado y apoyo-ruptura';
const clientPayload = buildAiGeneratePayload({
  prompt: 'Diseña una salida de balón',
  coachMethodologyRules: testDtRules,
  modalidad: 'Fútbol 11',
});
assert.equal(clientPayload.coachMethodologyRules, testDtRules);
const serverPrompt = apiGenerateHandler.buildTextPrompt(
  { prompt: 'Diseña una salida de balón', coachMethodologyRules: testDtRules },
  false,
  ['cono', 'pelota']
);
assert.ok(serverPrompt.includes('REGLAS METODOLÓGICAS PERMANENTES DEL DT'));
assert.ok(serverPrompt.includes('Perfilamiento orientado y apoyo-ruptura'));

const aiPanelSource = fs.readFileSync(
  path.resolve('src/components/AiAssistantPanel.tsx'),
  'utf8'
);
assert.ok(aiPanelSource.includes('pizarra_dt_methodology_rules'));
assert.ok(aiPanelSource.includes('🧠 Reglas del DT'));
assert.ok(aiPanelSource.includes('Guardar criterio táctico'));

// 6d. Enrutamiento multimodal a gemini-3.5-flash (thinkingBudget: 2048, temp 0.2) vs gemini-3.5-flash-lite
assert.equal(GEMINI_VISION_MODEL_ID, 'gemini-3.5-flash');
assert.equal(GEMINI_FAST_MODEL_ID, 'gemini-3.5-flash-lite');

const clientSimple = resolveClientAiModel({ prompt: 'Diseña un rondo 4v2' });
assert.equal(clientSimple.modelId, 'gemini-3.5-flash-lite');
assert.equal(clientSimple.mode, 'fast');
assert.equal(clientSimple.badgeLabel, 'gemini-3.5-flash-lite • Rápido');

const clientVideo = resolveClientAiModel({ hasVideo: true, prompt: 'Analiza este video' });
assert.equal(clientVideo.modelId, 'gemini-3.5-flash');
assert.equal(clientVideo.mode, 'vision');
assert.equal(clientVideo.badgeLabel, 'gemini-3.5-flash • Visión Táctica');

const clientDetailed = resolveClientAiModel({
  prompt: 'Calca este ejercicio en 16 fotogramas con pase al tercer hombre entre conos',
});
assert.equal(clientDetailed.modelId, 'gemini-3.5-flash');

const serverFast = apiGenerateHandler.resolveGeminiRouting({ prompt: 'Rondo 4v2 rápido' }, false);
assert.equal(serverFast.model, 'gemini-3.5-flash-lite');
assert.equal(serverFast.thinkingConfig, null);

const serverVision = apiGenerateHandler.resolveGeminiRouting({ prompt: 'Video drill' }, true);
assert.equal(serverVision.model, 'gemini-3.5-flash');
assert.equal(serverVision.fallbackModel, 'gemini-3.5-flash-lite');
assert.equal(serverVision.temperature, 0.2);
assert.deepEqual(serverVision.thinkingConfig, { thinkingBudget: 2048 });

const serverDetailedText = apiGenerateHandler.resolveGeminiRouting(
  { prompt: 'Genera 15 fotogramas con desmarque de apoyo y pase entre tortuguitas' },
  false
);
assert.equal(serverDetailedText.model, 'gemini-3.5-flash');
assert.deepEqual(serverDetailedText.thinkingConfig, { thinkingBudget: 2048 });

// 6e. Videos > 15s muestrean 12 fotogramas equidistantes
assert.equal(LONG_VIDEO_DURATION_THRESHOLD_SEC, 15);
assert.equal(LONG_VIDEO_EQUIDISTANT_FRAMES, 12);
const eqTimestamps = buildEquidistantTimestamps(28, 12);
assert.equal(eqTimestamps.length, 12);
for (let i = 1; i < eqTimestamps.length; i++) {
  assert.ok(eqTimestamps[i] > eqTimestamps[i - 1], 'Timestamps equidistantes deben crecer');
}
const mockProbeTs = Array.from({ length: 30 }, (_, i) => i);
const mockProbeScores = new Array(30).fill(1.5);
const eqIndices = selectDynamicKeyframeIndices(mockProbeTs, mockProbeScores, 29);
assert.equal(eqIndices.length, 12);
assert.equal(eqIndices[0], 0);
assert.equal(eqIndices[11], 29);

function collectTsFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

const tsFiles = collectTsFiles(path.resolve('src'));
const anyHits = [];
for (const file of tsFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split(/\r?\n/);
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;
    if (/:\s*any\b|\bas\s+any\b|<any>/.test(line)) {
      anyHits.push(`${path.relative(process.cwd(), file)}:${idx + 1}: ${trimmed}`);
    }
  });
}
assert.equal(anyHits.length, 0, `Se encontraron usos de 'any' en src/:\n${anyHits.join('\n')}`);

console.log('✅ TODAS LAS VERIFICACIONES DE PIZARRA UPGRADE PASARON CORRECTAMENTE.');
