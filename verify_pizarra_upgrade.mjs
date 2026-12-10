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
  FULL_PITCH_TEAM_X_BOUNDS,
  applySystemToTeam,
  getMediaPenaltyBoxBounds,
  isFullPitchMode,
  parseFormationString,
  shouldMirrorFormation,
} from './src/utils/formations.ts';
import {
  applyTeamFormationInState,
  createPristineBoardState,
  flipBoardState180,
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
  detectTacticalStructureFromPrompt,
  getTacticalLaneForY,
  getTacticalLaneNumberForY,
  getTacticalLaneSpec,
  isTeamAAttackingLeft,
  resolveExpectedLaneForDorsal,
  sanitizeAiPlayerName,
} from './src/engine/aiScenarioMapper.ts';
import {
  GEMINI_FAST_MODEL_ID,
  GEMINI_VISION_MODEL_ID,
  buildAiGeneratePayload,
  buildCompactBoardSnapshot,
  isIncrementalEditPrompt,
  resolveClientAiModel,
} from './src/services/geminiService.ts';
import {
  parseTacticalVoiceCommand,
  synthesizeBoardFromVoiceTokens,
} from './src/services/voiceTacticalParser.ts';
import {
  MIN_PLAYER_SEPARATION,
  detectTacticalIntentFromPrompt,
} from './src/engine/tacticalValidationLayer.ts';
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
      assert.equal(
        gkNormal.x,
        92.0,
        `Arquero debe ir en x=92 en ${sys.esquema} (${mode}, normal): x=${gkNormal.x}`
      );

      for (const p of normal) {
        if (p.dorsal === 1) continue;
        assert.ok(
          p.x >= normalBounds.outfieldMinX &&
            p.x <= normalBounds.outfieldMaxX &&
            p.x < normalBounds.arcApexX,
          `Jugador dorsal ${p.dorsal} dentro de área grande/medialuna en ${sys.esquema} (${mode}, normal): x=${p.x}`
        );
      }

      const gkFlipped = flipped.find((p) => p.dorsal === 1);
      assert.ok(gkFlipped, `Falta arquero en ${sys.esquema} (${mode}, flipped)`);
      assert.equal(
        gkFlipped.x,
        8.0,
        `Arquero debe ir en x=8 en ${sys.esquema} (${mode}, flipped): x=${gkFlipped.x}`
      );

      for (const p of flipped) {
        if (p.dorsal === 1) continue;
        assert.ok(
          p.x >= flippedBounds.outfieldMinX &&
            p.x <= flippedBounds.outfieldMaxX &&
            p.x > flippedBounds.arcApexX,
          `Jugador dorsal ${p.dorsal} dentro de área grande/medialuna en ${sys.esquema} (${mode}, flipped): x=${p.x}`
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
          assert.equal(s.x, 92.0);
        } else {
          assert.ok(
            s.x >= 10.0 && s.x <= 50.0,
            `Creador Libre ${scheme} fuera de [10..50] (${mode}, normal): dorsal ${s.dorsal} x=${s.x}`
          );
        }
      }
      for (const s of flippedSlots) {
        if (s.dorsal === 1) {
          assert.equal(s.x, 8.0);
        } else {
          assert.ok(
            s.x >= 50.0 && s.x <= 90.0,
            `Creador Libre ${scheme} fuera de [50..90] (${mode}, flipped): dorsal ${s.dorsal} x=${s.x}`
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

// 1-4-4-2 Doble cinco paralelo (5 y 8 en línea sobre eje central), bandas 7/11, segunda punta 10 y referencia 9
for (const mode442 of ['f11', 'f11_carriles']) {
  const p1442 = parseFormationString('1-4-4-2', mode442, { systemModalidad: 'f11', numberingStyle: 'ARG' });
  assert.deepEqual(sortRightToLeft(p1442.slice(1, 5), false).map((s) => s.dorsal), [4, 2, 6, 3]);
  assert.deepEqual(sortRightToLeft(p1442.slice(5, 9), false).map((s) => s.dorsal), [7, 5, 8, 11]);
  assert.deepEqual(sortRightToLeft(p1442.slice(9, 11), false).map((s) => s.dorsal), [10, 9]);
  const s5_442 = p1442.find((s) => s.dorsal === 5);
  const s8_442 = p1442.find((s) => s.dorsal === 8);
  const s10_442 = p1442.find((s) => s.dorsal === 10);
  const s9_442 = p1442.find((s) => s.dorsal === 9);
  assert.equal(s5_442.x, s8_442.x, `En 1-4-4-2 #5 y #8 deben ubicarse estrictamente en línea (${mode442})`);
  assert.ok(s10_442.x > s5_442.x && s10_442.x < s9_442.x, `En 1-4-4-2 el 10 sube junto/perfilado tras el 9 (${mode442})`);
}

// 1-4-2-2-2 Doble cinco [5, 8], bandas [7, 11], ataque [10, 9]
const p14222 = parseFormationString('1-4-2-2-2', 'f11', { systemModalidad: 'f11', numberingStyle: 'ARG' });
assert.deepEqual(sortRightToLeft(p14222.slice(1, 5), false).map((s) => s.dorsal), [4, 2, 6, 3]);
assert.deepEqual(sortRightToLeft(p14222.slice(5, 7), false).map((s) => s.dorsal), [5, 8]);
assert.deepEqual(sortRightToLeft(p14222.slice(7, 9), false).map((s) => s.dorsal), [7, 11]);
assert.deepEqual(sortRightToLeft(p14222.slice(9, 11), false).map((s) => s.dorsal), [10, 9]);

// 1-3-4-2-1 Defensa [4, 2, 6], doble cinco [5, 8] + carriles [7, 3], mediapuntas [10, 11], punta [9]
const p13421 = parseFormationString('1-3-4-2-1', 'f11', { systemModalidad: 'f11', numberingStyle: 'ARG' });
assert.deepEqual(sortRightToLeft(p13421.slice(1, 4), false).map((s) => s.dorsal), [4, 2, 6]);
assert.deepEqual(sortRightToLeft(p13421.slice(4, 8), false).map((s) => s.dorsal), [7, 5, 8, 3]);
assert.deepEqual(sortRightToLeft(p13421.slice(8, 10), false).map((s) => s.dorsal), [10, 11]);
assert.deepEqual(p13421.slice(10, 11).map((s) => s.dorsal), [9]);

// Fútbol 9 metodológico (defensa intacta + roles doble pivote / trivote)
const pF9_1323 = parseFormationString('1-3-2-3', 'f9', { systemModalidad: 'f9', numberingStyle: 'ARG' });
assert.deepEqual(sortRightToLeft(pF9_1323.slice(1, 4), false).map((s) => s.dorsal), [4, 2, 3]);
assert.deepEqual(sortRightToLeft(pF9_1323.slice(4, 6), false).map((s) => s.dorsal), [5, 8]);
assert.deepEqual(sortRightToLeft(pF9_1323.slice(6, 9), false).map((s) => s.dorsal), [7, 9, 11]);

const pF9_1332 = parseFormationString('1-3-3-2', 'f9', { systemModalidad: 'f9', numberingStyle: 'ARG' });
assert.deepEqual(sortRightToLeft(pF9_1332.slice(1, 4), false).map((s) => s.dorsal), [4, 2, 3]);
assert.deepEqual(sortRightToLeft(pF9_1332.slice(4, 7), false).map((s) => s.dorsal), [8, 5, 10]);
assert.deepEqual(sortRightToLeft(pF9_1332.slice(7, 9), false).map((s) => s.dorsal), [7, 9]);

const pF9_1341 = parseFormationString('1-3-4-1', 'f9', { systemModalidad: 'f9', numberingStyle: 'ARG' });
assert.deepEqual(sortRightToLeft(pF9_1341.slice(1, 4), false).map((s) => s.dorsal), [4, 2, 3]);
assert.deepEqual(sortRightToLeft(pF9_1341.slice(4, 8), false).map((s) => s.dorsal), [7, 5, 10, 11]);
assert.deepEqual(pF9_1341.slice(8, 9).map((s) => s.dorsal), [9]);

const pF9_1242 = parseFormationString('1-2-4-2', 'f9', { systemModalidad: 'f9', numberingStyle: 'ARG' });
assert.deepEqual(sortRightToLeft(pF9_1242.slice(1, 3), false).map((s) => s.dorsal), [2, 6]);
assert.deepEqual(sortRightToLeft(pF9_1242.slice(3, 7), false).map((s) => s.dorsal), [7, 5, 8, 11]);
assert.deepEqual(sortRightToLeft(pF9_1242.slice(7, 9), false).map((s) => s.dorsal), [10, 9]);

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
  assert.ok(p5.x < p10.x && p8.x < p10.x, `Doble cinco no está detrás del 10 en ${mode}`);
  assert.equal(p5.x, p8.x, `Doble cinco #5 y #8 deben ir paralelos en línea en ${mode}`);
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

console.log(
  '7. Validando F11/F9 intactos, flipBoardState180 (180° completo) y scroll adaptativo LeftToolbar...'
);

// 7a. Fútbol 11 (f11, f11_carriles) y Fútbol 9 (f9) completamente intactos
for (const fullMode of ['f11', 'f11_carriles']) {
  const f11A = applySystemToTeam(sys1433, 'A', DEFAULT_SQUAD, fullMode, false, 'ARG');
  const f11B = applySystemToTeam(sys1433, 'B', DEFAULT_SQUAD, fullMode, false, 'ARG');
  assert.equal(f11A[0].x, 6.8, `${fullMode} Equipo A GK alterado: ${f11A[0].x}`);
  assert.equal(f11B[0].x, 93.2, `${fullMode} Equipo B GK alterado: ${f11B[0].x}`);
  for (const p of f11A.slice(1)) {
    assert.ok(p.x >= 19.8 && p.x <= 48.0, `${fullMode} A fuera de mitad propia: ${p.x}`);
  }
  for (const p of f11B.slice(1)) {
    assert.ok(p.x >= 52.0 && p.x <= 80.2, `${fullMode} B fuera de mitad propia: ${p.x}`);
  }
}

const sysF9 = BASE_TACTICAL_SYSTEMS.find((s) => s.modalidad === 'f9');
assert.ok(sysF9);
const f9A = applySystemToTeam(sysF9, 'A', DEFAULT_SQUAD, 'f9', false, 'ARG');
const f9B = applySystemToTeam(sysF9, 'B', DEFAULT_SQUAD, 'f9', false, 'ARG');
assert.equal(f9A[0].x, 8.4, `f9 Equipo A GK alterado: ${f9A[0].x}`);
assert.equal(f9B[0].x, 91.6, `f9 Equipo B GK alterado: ${f9B[0].x}`);
for (const p of f9A.slice(1)) {
  assert.ok(p.x >= 19.0 && p.x <= 48.0, `f9 A fuera de mitad propia: ${p.x}`);
}

// 7b. Rotación sincronizada de 180° en flipBoardState180 (todos los fotogramas y entidades)
const mediaTeamANormal = applySystemToTeam(
  sys1433,
  'A',
  DEFAULT_SQUAD,
  'media_carriles',
  false,
  'ARG'
);
const mediaTeamAFlippedExpected = applySystemToTeam(
  sys1433,
  'A',
  DEFAULT_SQUAD,
  'media_carriles',
  true,
  'ARG'
);
const multiFrameBoard = sanitizeBoardState({
  ...INITIAL_BOARD_STATE,
  pitchMode: 'media_carriles',
  isPitchFlipped: false,
  equipment: [{ id: 'eq-flip-1', tipo: 'cono', x: 40, y: 25, color: '#f97316', rotation: 45 }],
  frames: [
    {
      id: 'f-1',
      paso: 1,
      jugadores: [
        ...mediaTeamANormal,
        { id: 'rival-b9', dorsal: 9, nombre: 'Rival 9', equipo: 'B', x: 22, y: 48 },
      ],
      pelotas: [{ id: 'ball-flip', x: 35, y: 40 }],
      flechas: [
        {
          id: 'arr-flip',
          tipo: 'curva_flecha',
          x1: 20,
          y1: 30,
          x2: 45,
          y2: 60,
          cx: 32,
          cy: 15,
          color: '#ffffff',
        },
      ],
      zonas: [
        { id: 'z-rect', forma: 'rect', x: 15, y: 20, width: 20, height: 15, color: '#4ade80' },
        {
          id: 'z-poly',
          forma: 'polygon',
          x: 30,
          y: 60,
          width: 20,
          height: 20,
          color: '#facc15',
          points: [
            { x: 30, y: 60 },
            { x: 50, y: 65 },
            { x: 40, y: 80 },
          ],
        },
      ],
      textos: [{ id: 'txt-flip', text: 'Salida', x: 25, y: 12, color: '#ffffff' }],
    },
    {
      id: 'f-2',
      paso: 2,
      jugadores: [
        { ...mediaTeamANormal[0] },
        { ...mediaTeamANormal[1], x: 42, y: 18 },
        { id: 'rival-b9', dorsal: 9, nombre: 'Rival 9', equipo: 'B', x: 28, y: 52 },
      ],
      pelotas: [{ id: 'ball-flip', x: 42, y: 18 }],
      flechas: [],
      zonas: [],
      textos: [],
    },
  ],
});

const onceFlipped = flipBoardState180(multiFrameBoard);
assert.equal(onceFlipped.isPitchFlipped, true);
assert.equal(onceFlipped.equipment[0].x, 60);
assert.equal(onceFlipped.equipment[0].y, 75);
assert.equal(onceFlipped.equipment[0].rotation, 225);

for (let i = 0; i < mediaTeamAFlippedExpected.length; i++) {
  const rotatedA = onceFlipped.frames[0].jugadores[i];
  const freshA = mediaTeamAFlippedExpected[i];
  assert.ok(
    Math.abs(rotatedA.x - freshA.x) <= 0.15 && Math.abs(rotatedA.y - freshA.y) <= 0.15,
    `Jugador ${rotatedA.dorsal} tras flip (${rotatedA.x},${rotatedA.y}) no coincide con sistema invertido (${freshA.x},${freshA.y})`
  );
}
const flippedRivalF1 = onceFlipped.frames[0].jugadores.find((p) => p.id === 'rival-b9');
assert.deepEqual({ x: flippedRivalF1.x, y: flippedRivalF1.y }, { x: 78, y: 52 });
const flippedRivalF2 = onceFlipped.frames[1].jugadores.find((p) => p.id === 'rival-b9');
assert.deepEqual({ x: flippedRivalF2.x, y: flippedRivalF2.y }, { x: 72, y: 48 });
assert.deepEqual({ x: onceFlipped.frames[0].pelotas[0].x, y: onceFlipped.frames[0].pelotas[0].y }, { x: 65, y: 60 });
assert.deepEqual({ x: onceFlipped.frames[1].pelotas[0].x, y: onceFlipped.frames[1].pelotas[0].y }, { x: 58, y: 82 });

const rotatedArrow = onceFlipped.frames[0].flechas[0];
assert.equal(rotatedArrow.x1, 80);
assert.equal(rotatedArrow.y1, 70);
assert.equal(rotatedArrow.x2, 55);
assert.equal(rotatedArrow.y2, 40);
assert.equal(rotatedArrow.cx, 68);
assert.equal(rotatedArrow.cy, 85);

const rotatedRect = onceFlipped.frames[0].zonas.find((z) => z.id === 'z-rect');
assert.equal(rotatedRect.x, 65);
assert.equal(rotatedRect.y, 65);
assert.equal(rotatedRect.width, 20);
assert.equal(rotatedRect.height, 15);

const rotatedPoly = onceFlipped.frames[0].zonas.find((z) => z.id === 'z-poly');
assert.deepEqual(rotatedPoly.points, [
  { x: 70, y: 40 },
  { x: 50, y: 35 },
  { x: 60, y: 20 },
]);
assert.equal(onceFlipped.frames[0].textos[0].x, 75);
assert.equal(onceFlipped.frames[0].textos[0].y, 88);

const twiceFlipped = flipBoardState180(onceFlipped);
assert.equal(twiceFlipped.isPitchFlipped, false);
assert.equal(twiceFlipped.equipment[0].x, 40);
assert.equal(twiceFlipped.equipment[0].y, 25);
assert.equal(twiceFlipped.equipment[0].rotation, 45);
assert.equal(twiceFlipped.frames[0].jugadores[0].x, 92);
assert.equal(twiceFlipped.frames[0].flechas[0].x1, 20);
assert.equal(twiceFlipped.frames[0].flechas[0].cx, 32);

// 7c. Verificación estática de barra lateral adaptativa PC/laptop
const leftToolbarSource = fs.readFileSync(path.resolve('src/components/LeftToolbar.tsx'), 'utf8');
assert.ok(leftToolbarSource.includes('overflow-y-auto'));
assert.ok(leftToolbarSource.includes('max-h-full'));
assert.ok(leftToolbarSource.includes('custom-scrollbar'));
assert.equal(leftToolbarSource.includes('no-scrollbar'), false, 'LeftToolbar no debe ocultar la barra con no-scrollbar');
assert.ok(leftToolbarSource.includes('lg:py-1'));
assert.ok(leftToolbarSource.includes('Sistemas') && leftToolbarSource.includes('Plantel'));

const equipPopoverSource = fs.readFileSync(
  path.resolve('src/components/EquipmentSelectorPopover.tsx'),
  'utf8'
);
assert.ok(equipPopoverSource.includes('Materiales') && equipPopoverSource.includes('lg:py-1'));

console.log(
  '8. Validando separación estricta por mitades en Cancha Completa F11/F9 (A <= 48%, B >= 52%)...'
);

assert.equal(isFullPitchMode('f11'), true);
assert.equal(isFullPitchMode('f11_carriles'), true);
assert.equal(isFullPitchMode('f9'), true);
assert.equal(isFullPitchMode('media'), false);
assert.equal(isFullPitchMode('media_carriles'), false);
assert.deepEqual(FULL_PITCH_TEAM_X_BOUNDS, {
  A: { minX: 5, maxX: 48 },
  B: { minX: 52, maxX: 95 },
});

const fullPitchModesToCheck = ['f11', 'f11_carriles', 'f9'];
const freeCreatorFullSchemes = [
  ...customFreeSchemes,
  '4-4-2',
  '1-5-4-1',
];

for (const fullMode of fullPitchModesToCheck) {
  for (const flippedFlag of [false, true]) {
    for (const sys of BASE_TACTICAL_SYSTEMS) {
      const placedA = applySystemToTeam(sys, 'A', DEFAULT_SQUAD, fullMode, flippedFlag, 'ARG');
      const placedB = applySystemToTeam(sys, 'B', DEFAULT_SQUAD, fullMode, flippedFlag, 'ARG');

      let dualFullState = createPristineBoardState(
        INITIAL_BOARD_STATE.teamAppearance,
        fullMode,
        'animation'
      );
      dualFullState.isPitchFlipped = flippedFlag;
      dualFullState = applyTeamFormationInState(dualFullState, 'A', placedA);
      dualFullState = applyTeamFormationInState(dualFullState, 'B', placedB);

      const finalA = dualFullState.frames[0].jugadores.filter((p) => p.equipo === 'A');
      const finalB = dualFullState.frames[0].jugadores.filter((p) => p.equipo === 'B');
      assert.equal(finalA.length, sys.posiciones.length);
      assert.equal(finalB.length, sys.posiciones.length);

      for (const p of finalA) {
        assert.ok(
          p.x >= 5.0 && p.x <= 48.0,
          `Invasión Equipo A en ${fullMode} (${sys.esquema}, flipped=${flippedFlag}): dorsal ${p.dorsal} x=${p.x}`
        );
      }
      for (const p of finalB) {
        assert.ok(
          p.x >= 52.0 && p.x <= 95.0,
          `Invasión Equipo B en ${fullMode} (${sys.esquema}, flipped=${flippedFlag}): dorsal ${p.dorsal} x=${p.x}`
        );
      }

      const gkA = finalA.find((p) => p.dorsal === 1);
      const gkB = finalB.find((p) => p.dorsal === 1);
      assert.ok(gkA && gkB, `Falta arquero en ${fullMode} (${sys.esquema})`);
      assert.ok(
        finalA.filter((p) => p.dorsal !== 1).every((p) => p.x > gkA.x),
        `Arquero A no defiende arco izquierdo en ${fullMode} (${sys.esquema})`
      );
      assert.ok(
        finalB.filter((p) => p.dorsal !== 1).every((p) => p.x < gkB.x),
        `Arquero B no defiende arco derecho en ${fullMode} (${sys.esquema})`
      );

      const maxAX = Math.max(...finalA.map((p) => p.x));
      const minBX = Math.min(...finalB.map((p) => p.x));
      assert.ok(maxAX <= 48.0 && minBX >= 52.0 && maxAX < minBX);
    }

    for (const scheme of freeCreatorFullSchemes) {
      const slotsA = parseFormationString(scheme, fullMode, {
        team: 'A',
        isPitchFlipped: flippedFlag,
        numberingStyle: 'ARG',
      });
      const slotsB = parseFormationString(scheme, fullMode, {
        team: 'B',
        isPitchFlipped: flippedFlag,
        numberingStyle: 'ARG',
      });
      assert.ok(slotsA.length > 0 && slotsA.length === slotsB.length);
      for (const s of slotsA) {
        assert.ok(
          s.x >= 5.0 && s.x <= 48.0,
          `Creador Libre A fuera de [5..48] en ${fullMode} (${scheme}, flipped=${flippedFlag}): x=${s.x}`
        );
      }
      for (const s of slotsB) {
        assert.ok(
          s.x >= 52.0 && s.x <= 95.0,
          `Creador Libre B fuera de [52..95] en ${fullMode} (${scheme}, flipped=${flippedFlag}): x=${s.x}`
        );
      }
    }
  }

  // Sistema personalizado guardado desde Media Cancha aplicado a Cancha Completa
  const savedFromHalfSystem = {
    id: 'custom-half-origin',
    nombre: 'Sistema guardado desde Media',
    esquema: '1-4-3-3',
    modalidad: 'custom',
    esPersonalizado: true,
    numberingStyle: 'ARG',
    posiciones: [
      { dorsal: 1, posicion: 'ARQ', x: 8.0, y: 50 },
      { dorsal: 4, posicion: 'LD', x: 54.6, y: 85 },
      { dorsal: 2, posicion: 'DFC', x: 50.8, y: 62 },
      { dorsal: 6, posicion: 'DFC', x: 50.8, y: 38 },
      { dorsal: 3, posicion: 'LI', x: 54.6, y: 15 },
      { dorsal: 5, posicion: 'MCD', x: 65.9, y: 50 },
      { dorsal: 8, posicion: 'MC', x: 71.9, y: 69 },
      { dorsal: 10, posicion: 'MCO', x: 72.1, y: 31 },
      { dorsal: 7, posicion: 'ED', x: 84.6, y: 84 },
      { dorsal: 9, posicion: 'DC', x: 88.6, y: 50 },
      { dorsal: 11, posicion: 'EI', x: 84.6, y: 16 },
    ],
  };

  const projA = applySystemToTeam(savedFromHalfSystem, 'A', DEFAULT_SQUAD, fullMode, false, 'ARG');
  const projB = applySystemToTeam(savedFromHalfSystem, 'B', DEFAULT_SQUAD, fullMode, false, 'ARG');
  assert.ok(projA.every((p) => p.x >= 5.0 && p.x <= 48.0), `Custom media->${fullMode} A invadió mitad`);
  assert.ok(projB.every((p) => p.x >= 52.0 && p.x <= 95.0), `Custom media->${fullMode} B invadió mitad`);
  assert.ok(new Set(projA.map((p) => p.x)).size >= 4, `Custom media->${fullMode} A se apiló sin proyectar`);
  assert.ok(new Set(projB.map((p) => p.x)).size >= 4, `Custom media->${fullMode} B se apiló sin proyectar`);

  // Candado directo en applyTeamFormationInState incluso ante coordenadas invasivas
  let guardedBoard = createPristineBoardState(INITIAL_BOARD_STATE.teamAppearance, fullMode, 'animation');
  guardedBoard = applyTeamFormationInState(guardedBoard, 'A', [
    { id: 'inv-a', dorsal: 9, nombre: 'Jugador 9', equipo: 'A', x: 75, y: 50 },
  ]);
  guardedBoard = applyTeamFormationInState(guardedBoard, 'B', [
    { id: 'inv-b', dorsal: 9, nombre: 'Rival 9', equipo: 'B', x: 20, y: 50 },
  ]);
  const guardedA = guardedBoard.frames[0].jugadores.find((p) => p.id === 'inv-a');
  const guardedB = guardedBoard.frames[0].jugadores.find((p) => p.id === 'inv-b');
  assert.equal(guardedA.x, 48);
  assert.equal(guardedB.x, 52);
}

console.log('9. Validando Matriz Estricta de 5 Carriles, Estructuras Tácticas, Orientación Dinámica y Edición Incremental...');
// 9a. Simetría exacta de Carril 1..5 según attackingLeft (Normal vs Invertir campo)
assert.equal(isTeamAAttackingLeft('f11', false), false);
assert.equal(isTeamAAttackingLeft('f11', true), true);
assert.equal(isTeamAAttackingLeft('media_carriles', true), true);

const normalLanes = [1, 2, 3, 4, 5].map((n) => getTacticalLaneSpec(n, false));
assert.deepEqual(
  normalLanes.map((l) => [l.laneNumber, l.yMin, l.yMax, l.yCenter]),
  [
    [1, 82, 96, 89],
    [2, 62, 79, 70.5],
    [3, 41, 59, 50],
    [4, 21, 38, 29.5],
    [5, 4, 18, 11],
  ]
);
const flippedLanes = [1, 2, 3, 4, 5].map((n) => getTacticalLaneSpec(n, true));
assert.deepEqual(
  flippedLanes.map((l) => [l.laneNumber, l.yMin, l.yMax, l.yCenter]),
  [
    [1, 4, 18, 11],
    [2, 21, 38, 29.5],
    [3, 41, 59, 50],
    [4, 62, 79, 70.5],
    [5, 82, 96, 89],
  ]
);
for (const n of [1, 2, 3, 4, 5]) {
  assert.equal(getTacticalLaneNumberForY(getTacticalLaneSpec(n, false).yCenter, false), n);
  assert.equal(getTacticalLaneNumberForY(getTacticalLaneSpec(n, true).yCenter, true), n);
}

// 9b. Asignación determinística por estructura (Línea de 4, Doble Cinco, Trivote, Extremos)
assert.deepEqual(detectTacticalStructureFromPrompt('Salida 4-3-3 por fuera'), {
  structure: '4-3-3',
  wingerMode: 'amplitud',
});
assert.deepEqual(detectTacticalStructureFromPrompt('Ataque 4-2-3-1 con extremo en carril interno'), {
  structure: '4-2-3-1',
  wingerMode: 'interno',
});
assert.deepEqual(
  [4, 2, 6, 3].map((d) => resolveExpectedLaneForDorsal(d, '4-3-3', 'amplitud')),
  [1, 2, 4, 5]
);
assert.deepEqual(
  [5, 8].map((d) => resolveExpectedLaneForDorsal(d, '4-2-3-1', 'amplitud')),
  [3, 3]
);
assert.ok([2, 3, 4].includes(resolveExpectedLaneForDorsal(10, '4-2-3-1', 'amplitud')));
assert.deepEqual(
  [5, 8, 10].map((d) => resolveExpectedLaneForDorsal(d, '4-3-3', 'amplitud')),
  [3, 2, 4]
);
assert.deepEqual(
  [7, 11].map((d) => resolveExpectedLaneForDorsal(d, '4-3-3', 'amplitud')),
  [1, 5]
);
assert.deepEqual(
  [7, 11].map((d) => resolveExpectedLaneForDorsal(d, '4-3-3', 'interno')),
  [2, 4]
);

// 9c. compileAiScenarioToBoardState corrige dorsales invertidos (#2/#6, #4/#3, #5/#8, #8/#10) y respeta Invertir campo
const inverted433Scenario = {
  nombre: 'Salida 4-3-3 con extremos en carril interno',
  objetivo: 'Superioridad interior',
  fase: 'Creación',
  nivel: 'Sub-19',
  descripcion: 'Circulación por carril interno entre líneas',
  tacticalPrompt: 'Arma un 4-3-3 con extremos en carril interno manteniendo estructura real',
  materialesEnCancha: [{ tipo: 'cono', label: 'Cono', x: 55, y: 50 }],
  fotogramas: [
    {
      paso: 1,
      jugadores: [
        { dorsal: 1, nombre: 'Arquero', equipo: 'A', x: 8, y: 50 },
        { dorsal: 3, nombre: 'LI', equipo: 'A', x: 22, y: 90 },
        { dorsal: 6, nombre: 'DFCI', equipo: 'A', x: 20, y: 71 },
        { dorsal: 2, nombre: 'DFCD', equipo: 'A', x: 20, y: 29 },
        { dorsal: 4, nombre: 'LD', equipo: 'A', x: 22, y: 10 },
        { dorsal: 5, nombre: 'MCD', equipo: 'A', x: 34, y: 31 },
        { dorsal: 10, nombre: 'MCO', equipo: 'A', x: 42, y: 70 },
        { dorsal: 8, nombre: 'MC', equipo: 'A', x: 42, y: 29 },
        { dorsal: 11, nombre: 'EI', equipo: 'A', x: 46, y: 90 },
        { dorsal: 7, nombre: 'ED', equipo: 'A', x: 46, y: 10 },
        { dorsal: 9, nombre: 'DC', equipo: 'A', x: 47, y: 50 },
      ],
      pelotas: [{ x: 20, y: 71 }],
      flechas: [
        {
          tipo: 'pase',
          color: '#ffffff',
          x1: 20,
          y1: 71,
          x2: 34,
          y2: 50,
        },
      ],
      zonas: [],
    },
    {
      paso: 2,
      jugadores: [
        { dorsal: 1, nombre: 'Arquero', equipo: 'A', x: 8, y: 50 },
        { dorsal: 3, nombre: 'LI', equipo: 'A', x: 24, y: 90 },
        { dorsal: 6, nombre: 'DFCI', equipo: 'A', x: 22, y: 71 },
        { dorsal: 2, nombre: 'DFCD', equipo: 'A', x: 22, y: 29 },
        { dorsal: 4, nombre: 'LD', equipo: 'A', x: 24, y: 10 },
        { dorsal: 5, nombre: 'MCD', equipo: 'A', x: 36, y: 31 },
        { dorsal: 10, nombre: 'MCO', equipo: 'A', x: 44, y: 70 },
        { dorsal: 8, nombre: 'MC', equipo: 'A', x: 44, y: 29 },
        { dorsal: 11, nombre: 'EI', equipo: 'A', x: 47, y: 90 },
        { dorsal: 7, nombre: 'ED', equipo: 'A', x: 47, y: 10 },
        { dorsal: 9, nombre: 'DC', equipo: 'A', x: 48, y: 50 },
      ],
      pelotas: [{ x: 36, y: 50 }],
      flechas: [],
      zonas: [],
    },
  ],
};

for (const flipped of [false, true]) {
  const scenarioVariant = {
    ...inverted433Scenario,
    fotogramas: inverted433Scenario.fotogramas.map((fg) => ({
      ...fg,
      jugadores: fg.jugadores.map((j) => ({
        ...j,
        x: flipped ? 100 - j.x : j.x,
        y: flipped ? 100 - j.y : j.y,
      })),
      pelotas: fg.pelotas.map((b) => ({
        ...b,
        x: flipped ? 100 - b.x : b.x,
        y: flipped ? 100 - b.y : b.y,
      })),
      flechas: fg.flechas.map((a) => ({
        ...a,
        x1: flipped ? 100 - a.x1 : a.x1,
        y1: flipped ? 100 - a.y1 : a.y1,
        x2: flipped ? 100 - a.x2 : a.x2,
        y2: flipped ? 100 - a.y2 : a.y2,
      })),
    })),
  };
  const compiled433 = compileAiScenarioToBoardState(scenarioVariant, {
    activePitchMode: 'f11_carriles',
    isPitchFlipped: flipped,
    showPlayerNames: false,
    allowedEquipmentTypes: ['cono', 'pelota'],
  });
  assert.equal(compiled433.frames.length, 2, 'Debe preservar los 2 fotogramas animados');
  assert.equal(compiled433.frames[0].flechas.length, 1, 'Debe conservar la flecha de pase');
  for (const frame of compiled433.frames) {
    const byDorsal = (d) => frame.jugadores.find((p) => p.equipo === 'A' && p.dorsal === d);
    assert.equal(getTacticalLaneNumberForY(byDorsal(4).y, flipped), 1);
    assert.equal(getTacticalLaneNumberForY(byDorsal(2).y, flipped), 2);
    assert.equal(getTacticalLaneNumberForY(byDorsal(6).y, flipped), 4);
    assert.equal(getTacticalLaneNumberForY(byDorsal(3).y, flipped), 5);
    assert.equal(getTacticalLaneNumberForY(byDorsal(5).y, flipped), 3);
    assert.equal(getTacticalLaneNumberForY(byDorsal(8).y, flipped), 2);
    assert.equal(getTacticalLaneNumberForY(byDorsal(10).y, flipped), 4);
    assert.equal(getTacticalLaneNumberForY(byDorsal(7).y, flipped), 2);
    assert.equal(getTacticalLaneNumberForY(byDorsal(11).y, flipped), 4);
    for (const jp of frame.jugadores) {
      assert.equal(jp.nombre, `Jugador ${jp.dorsal}`);
    }
  }
}

const doublePivot4231Scenario = {
  ...inverted433Scenario,
  nombre: 'Bloque 4-2-3-1 doble cinco',
  objetivo: 'Doble pivote y amplitud',
  descripcion: 'Sistema 4-2-3-1 con extremos en amplitud',
  tacticalPrompt: 'Arma un 4-2-3-1 con doble cinco y extremos abiertos',
  fotogramas: [
    {
      paso: 1,
      jugadores: [
        { dorsal: 1, nombre: 'A1', equipo: 'A', x: 8, y: 50 },
        { dorsal: 4, nombre: 'A4', equipo: 'A', x: 20, y: 89 },
        { dorsal: 2, nombre: 'A2', equipo: 'A', x: 18, y: 70 },
        { dorsal: 6, nombre: 'A6', equipo: 'A', x: 18, y: 30 },
        { dorsal: 3, nombre: 'A3', equipo: 'A', x: 20, y: 11 },
        { dorsal: 5, nombre: 'A5', equipo: 'A', x: 32, y: 70 },
        { dorsal: 8, nombre: 'A8', equipo: 'A', x: 32, y: 30 },
        { dorsal: 10, nombre: 'A10', equipo: 'A', x: 40, y: 50 },
        { dorsal: 7, nombre: 'A7', equipo: 'A', x: 44, y: 70 },
        { dorsal: 11, nombre: 'A11', equipo: 'A', x: 44, y: 30 },
        { dorsal: 9, nombre: 'A9', equipo: 'A', x: 47, y: 50 },
      ],
      pelotas: [],
      flechas: [],
      zonas: [],
    },
  ],
};
const compiled4231 = compileAiScenarioToBoardState(doublePivot4231Scenario, {
  activePitchMode: 'f11_carriles',
  isPitchFlipped: false,
  allowedEquipmentTypes: ['cono', 'pelota'],
});
const p5Doble = compiled4231.frames[0].jugadores.find((p) => p.dorsal === 5);
const p8Doble = compiled4231.frames[0].jugadores.find((p) => p.dorsal === 8);
const p7Doble = compiled4231.frames[0].jugadores.find((p) => p.dorsal === 7);
const p11Doble = compiled4231.frames[0].jugadores.find((p) => p.dorsal === 11);
assert.equal(getTacticalLaneNumberForY(p5Doble.y, false), 3);
assert.equal(getTacticalLaneNumberForY(p8Doble.y, false), 3);
assert.equal(p5Doble.x, p8Doble.x);
assert.equal(getTacticalLaneNumberForY(p7Doble.y, false), 1);
assert.equal(getTacticalLaneNumberForY(p11Doble.y, false), 5);

// 9d. Inyección dinámica de Matriz de 5 Carriles + Snapshot Base + Routing en api/ai/generate.js
const normalServerPrompt = apiGenerateHandler.buildTextPrompt(
  {
    prompt: 'Mantener la base y mover el 7 al carril interno derecho',
    pitchModeActual: 'f11_carriles',
    isPitchFlipped: false,
    baseBoardSnapshot: {
      pitchMode: 'f11_carriles',
      isPitchFlipped: false,
      activeFrameIndex: 0,
      players: [{ dorsal: 7, equipo: 'A', x: 42, y: 89 }],
      equipment: [],
    },
  },
  false,
  ['cono', 'pelota']
);
assert.ok(normalServerPrompt.includes('MATRIZ ACTIVA DE 5 CARRILES'));
assert.ok(normalServerPrompt.includes('ESTADO BASE ACTUAL DEL LIENZO'));
assert.ok(normalServerPrompt.includes('ESTÁNDAR'));
assert.ok(normalServerPrompt.includes('Carril 1 (Exterior Derecho): y: 82..96'));

const flippedServerPrompt = apiGenerateHandler.buildTextPrompt(
  {
    prompt: 'Salida 4-3-3',
    pitchModeActual: 'f11_carriles',
    isPitchFlipped: true,
  },
  false,
  ['cono', 'pelota']
);
assert.ok(flippedServerPrompt.includes('INVERTIDA ("Invertir campo" ACTIVO'));
assert.ok(flippedServerPrompt.includes('Carril 1 (Exterior Derecho): y: 4..18'));
assert.equal(
  apiGenerateHandler.isIncrementalEditPrompt('Mantener la base, agregar 2 conos en carril central'),
  true
);
assert.equal(isIncrementalEditPrompt('Mantener la base, cambiar dorsal 8 por 14'), true);
assert.equal(
  apiGenerateHandler.resolveGeminiRouting(
    { prompt: 'Mantener la base, mover el #7 al carril interno derecho' },
    false
  ).model,
  'gemini-3.5-flash'
);

// 9e. Edición Incremental por Botón Aplicar / Dictado conservando base, flechas, pelotas, zonas y rivales
for (const flippedInc of [false, true]) {
  const baseIncBoard = createPristineBoardState(INITIAL_BOARD_STATE.teamAppearance, 'f11_carriles', 'animation');
  const lane1Y = getTacticalLaneSpec(1, flippedInc).yCenter;
  const lane2Y = getTacticalLaneSpec(2, flippedInc).yCenter;
  const lane3Y = getTacticalLaneSpec(3, flippedInc).yCenter;
  const lane4Y = getTacticalLaneSpec(4, flippedInc).yCenter;
  const baseSeedBoard = {
    ...baseIncBoard,
    isPitchFlipped: flippedInc,
    equipment: [
      { id: 'eq-seed-1', tipo: 'plato', x: 35, y: 20, color: '#eab308', rotation: 0, scale: 1 },
    ],
    frames: [
      {
        id: 'inc-f1',
        paso: 1,
        durationMs: 1200,
        jugadores: [
          { id: 'a-7', dorsal: 7, nombre: 'Jugador 7', equipo: 'A', x: 42, y: lane1Y },
          { id: 'a-8', dorsal: 8, nombre: 'Jugador 8', equipo: 'A', x: 34, y: lane2Y },
          { id: 'a-9', dorsal: 9, nombre: 'Jugador 9', equipo: 'A', x: 46, y: lane3Y },
          { id: 'b-5', dorsal: 5, nombre: 'Rival 5', equipo: 'B', x: 64, y: lane4Y },
        ],
        pelotas: [{ id: 'ball-seed', x: 34, y: lane2Y }],
        flechas: [
          {
            id: 'arrow-seed',
            tipo: 'pase',
            x1: 34,
            y1: lane2Y,
            x2: 42,
            y2: lane1Y,
            color: '#facc15',
          },
        ],
        zonas: [
          {
            id: 'zone-seed',
            forma: 'rect',
            x: 30,
            y: 18,
            width: 18,
            height: 25,
            color: '#22c55e',
            fillOpacity: 0.25,
          },
        ],
      },
      {
        id: 'inc-f2',
        paso: 2,
        durationMs: 1400,
        jugadores: [
          { id: 'a-7-f2', dorsal: 7, nombre: 'Jugador 7', equipo: 'A', x: 45, y: lane1Y },
          { id: 'a-8-f2', dorsal: 8, nombre: 'Jugador 8', equipo: 'A', x: 36, y: lane2Y },
          { id: 'b-5-f2', dorsal: 5, nombre: 'Rival 5', equipo: 'B', x: 66, y: lane4Y },
        ],
        pelotas: [{ id: 'ball-seed-2', x: 45, y: lane1Y }],
        flechas: [],
        zonas: [],
      },
    ],
  };

  const snap = buildCompactBoardSnapshot(baseSeedBoard);
  assert.equal(snap.isPitchFlipped, flippedInc);

  const parsedMoveCones = parseTacticalVoiceCommand(
    'Mantener la base, mover el #7 al carril interno derecho y agregar 2 conos en carril central'
  );
  assert.equal(parsedMoveCones.isIncrementalEdit, true);
  const afterMoveCones = synthesizeBoardFromVoiceTokens(parsedMoveCones, baseSeedBoard);

  assert.equal(afterMoveCones.frames.length, 2, 'Edición incremental no debe destruir frames');
  assert.equal(afterMoveCones.frames[0].flechas[0].id, 'arrow-seed', 'Flecha original intacta');
  assert.equal(afterMoveCones.frames[0].zonas[0].id, 'zone-seed', 'Zona original intacta');
  assert.equal(afterMoveCones.frames[0].pelotas[0].id, 'ball-seed', 'Pelota original intacta');
  assert.equal(afterMoveCones.equipment.filter((e) => e.tipo === 'plato').length, 1);
  const addedCones = afterMoveCones.equipment.filter((e) => e.tipo === 'cono');
  assert.equal(addedCones.length, 2, 'Debe agregar exactamente 2 conos');
  assert.ok(addedCones.every((c) => getTacticalLaneNumberForY(c.y, flippedInc) === 3));

  const moved7 = afterMoveCones.frames[0].jugadores.find((p) => p.equipo === 'A' && p.dorsal === 7);
  const untouched8 = afterMoveCones.frames[0].jugadores.find((p) => p.equipo === 'A' && p.dorsal === 8);
  const untouchedB5 = afterMoveCones.frames[0].jugadores.find((p) => p.equipo === 'B' && p.dorsal === 5);
  assert.equal(getTacticalLaneNumberForY(moved7.y, flippedInc), 2, `#7 movido a carril 2 (flipped=${flippedInc})`);
  assert.equal(moved7.x, 42, 'Coordenada X de #7 conservada al cambiar solo de carril');
  assert.deepEqual(
    { x: untouched8.x, y: untouched8.y },
    { x: 34, y: lane2Y },
    'Jugador #8 no editado debe quedar intacto'
  );
  assert.deepEqual(
    { x: untouchedB5.x, y: untouchedB5.y },
    { x: 64, y: lane4Y },
    'Rival #5 no editado debe quedar intacto'
  );

  const parsedDorsalSwap = parseTacticalVoiceCommand('Mantener la base, cambiar dorsal 8 por 14');
  assert.equal(parsedDorsalSwap.isIncrementalEdit, true);
  const afterDorsal = synthesizeBoardFromVoiceTokens(parsedDorsalSwap, afterMoveCones);
  assert.equal(afterDorsal.frames[0].jugadores.some((p) => p.dorsal === 8 && p.equipo === 'A'), false);
  const renamed14 = afterDorsal.frames[0].jugadores.find((p) => p.dorsal === 14 && p.equipo === 'A');
  assert.ok(renamed14);
  assert.equal(renamed14.nombre, 'Jugador 14');
  assert.deepEqual({ x: renamed14.x, y: renamed14.y }, { x: 34, y: lane2Y });
  assert.equal(
    afterDorsal.frames[1].jugadores.find((p) => p.id === 'a-8-f2').dorsal,
    14,
    'Cambio de dorsal debe propagarse a todos los frames'
  );
}

console.log('10. Validando Reglas Estrictas de Sistemas, Doble Cinco Paralelo, Nomenclatura Exacta e Inversión Táctica Anti-Colisión...');

function assertMinOutfieldSeparation(players, label, minSep = MIN_PLAYER_SEPARATION) {
  const outfield = players.filter((p) => p.dorsal !== 1 && p.rolEntidad !== 'staff');
  for (let i = 0; i < outfield.length; i++) {
    for (let j = i + 1; j < outfield.length; j++) {
      const dist = Math.hypot(outfield[i].x - outfield[j].x, outfield[i].y - outfield[j].y);
      assert.ok(
        dist >= minSep - 0.05,
        `Colisión detectada entre #${outfield[i].dorsal} y #${outfield[j].dorsal} en ${label}: dist=${dist.toFixed(2)} < ${minSep}`
      );
    }
  }
}

// 10a. Plantillas rápidas: Doble Cinco (#5 y #8 estrictamente paralelos en Carril 3), #10 arriba en 1-4-4-2, #7/#11 cerrados en 1-3-4-3 y abiertos en 1-4-3-3
const doublePivotTemplates = ['1-4-2-3-1', '1-4-4-2', '1-3-4-3', '1-4-2-2-2', '1-3-4-2-1'];
for (const mode of ['f11', 'f11_carriles', 'media']) {
  for (const scheme of doublePivotTemplates) {
    const sys = BASE_TACTICAL_SYSTEMS.find((s) => s.esquema === scheme) || {
      id: `custom-${scheme}`,
      nombre: scheme,
      esquema: scheme,
      modalidad: 'f11',
      esPersonalizado: false,
      numberingStyle: 'ARG',
      posiciones: parseFormationString(scheme, 'f11', { systemModalidad: 'f11', numberingStyle: 'ARG' }),
    };

    const placedA = applySystemToTeam(sys, 'A', DEFAULT_SQUAD, mode, false, 'ARG');
    const attackingLeftA = mode === 'media';
    const p5 = placedA.find((p) => p.dorsal === 5);
    const p8 = placedA.find((p) => p.dorsal === 8);
    assert.ok(p5 && p8, `Falta doble cinco en ${scheme} (${mode})`);
    assert.equal(p5.x, p8.x, `Doble cinco #5 y #8 deben ser estrictamente paralelos en ${scheme} (${mode})`);
    assert.equal(getTacticalLaneNumberForY(p5.y, attackingLeftA), 3, `#5 fuera de Carril 3 en ${scheme} (${mode})`);
    assert.equal(getTacticalLaneNumberForY(p8.y, attackingLeftA), 3, `#8 fuera de Carril 3 en ${scheme} (${mode})`);
    assertMinOutfieldSeparation(placedA, `${scheme} Team A (${mode})`);

    if (mode !== 'media') {
      assert.ok(placedA.every((p) => p.x >= 5 && p.x <= 48), `${scheme} Team A invadió mitad derecha en ${mode}`);
      const placedB = applySystemToTeam(sys, 'B', DEFAULT_SQUAD, mode, false, 'ARG');
      const b5 = placedB.find((p) => p.dorsal === 5);
      const b8 = placedB.find((p) => p.dorsal === 8);
      assert.equal(b5.x, b8.x, `Equipo B #5 y #8 deben quedar paralelos en ${scheme} (${mode})`);
      assert.ok(placedB.every((p) => p.x >= 52 && p.x <= 95), `${scheme} Team B invadió mitad izquierda en ${mode}`);
      assertMinOutfieldSeparation(placedB, `${scheme} Team B (${mode})`);
    } else {
      assert.ok(placedA.filter((p) => p.dorsal !== 1).every((p) => p.x >= 10 && p.x <= 50));
    }

    if (scheme === '1-3-4-3') {
      const p7 = placedA.find((p) => p.dorsal === 7);
      const p11 = placedA.find((p) => p.dorsal === 11);
      const p10 = placedA.find((p) => p.dorsal === 10);
      const p3 = placedA.find((p) => p.dorsal === 3);
      assert.equal(getTacticalLaneNumberForY(p7.y, attackingLeftA), 2, `1-3-4-3 #7 debe cerrarse a C2 (${mode})`);
      assert.equal(getTacticalLaneNumberForY(p11.y, attackingLeftA), 4, `1-3-4-3 #11 debe cerrarse a C4 (${mode})`);
      assert.equal(getTacticalLaneNumberForY(p10.y, attackingLeftA), 1, `1-3-4-3 carrilero #10 en C1 (${mode})`);
      assert.equal(getTacticalLaneNumberForY(p3.y, attackingLeftA), 5, `1-3-4-3 carrilero #3 en C5 (${mode})`);
    }
  }
}

const f11_1433 = applySystemToTeam(
  BASE_TACTICAL_SYSTEMS.find((s) => s.esquema === '1-4-3-3'),
  'A',
  DEFAULT_SQUAD,
  'f11_carriles',
  false,
  'ARG'
);
assert.equal(getTacticalLaneNumberForY(f11_1433.find((p) => p.dorsal === 7).y, false), 1);
assert.equal(getTacticalLaneNumberForY(f11_1433.find((p) => p.dorsal === 11).y, false), 5);
assertMinOutfieldSeparation(f11_1433, '1-4-3-3 f11_carriles');

// 10b. Nomenclatura Exacta e Intención Táctica (detectTacticalIntentFromPrompt)
const intent343Short = detectTacticalIntentFromPrompt('Arma un 3-4-3 ofensivo');
assert.equal(intent343Short.structure, '3-4-3');
assert.equal(intent343Short.wingerMode, 'interno');
assert.equal(intent343Short.isThreeBack, true);
assert.equal(intent343Short.isDoublePivot, true);

const intent1343 = detectTacticalIntentFromPrompt('Sistema 1-3-4-3 con presión alta');
assert.equal(intent1343.structure, '3-4-3');
assert.equal(intent1343.wingerMode, 'interno');

const intent3421 = detectTacticalIntentFromPrompt('Organiza un 1-3-4-2-1 frente a bloque alto');
assert.equal(intent3421.structure, '3-4-2-1');
assert.equal(intent3421.isThreeBack, true);
assert.equal(intent3421.isDoublePivot, true);

const intent4231Interior = detectTacticalIntentFromPrompt('1-4-2-3-1 con juego interior');
assert.equal(intent4231Interior.structure, '4-2-3-1');
assert.equal(intent4231Interior.wingerMode, 'interno');
assert.equal(intent4231Interior.wingerModeExplicit, true);

const intentFbOnly = detectTacticalIntentFromPrompt('1-4-3-3 con 3 y 4 a carriles internos');
assert.equal(intentFbOnly.structure, '4-3-3');
assert.equal(intentFbOnly.fullbackMode, 'interno');
assert.equal(intentFbOnly.fullbackModeExplicit, true);
assert.equal(intentFbOnly.wingerMode, 'amplitud');
assert.equal(intentFbOnly.wingerModeExplicit, false);

const intent343OpenWingers = detectTacticalIntentFromPrompt('1-3-4-3 con 7 y 11 abiertos');
assert.equal(intent343OpenWingers.structure, '3-4-3');
assert.equal(intent343OpenWingers.wingerMode, 'amplitud');
assert.equal(intent343OpenWingers.wingerModeExplicit, true);

const intentStaggered = detectTacticalIntentFromPrompt('1-4-2-3-1 con 5 y 8 escalonados');
assert.equal(intentStaggered.pivotAlignment, 'escalonado');

// 10c. Validación de JSON Gemini con colisiones inducidas e inversión lateral (normal y flipped)
for (const flipped of [false, true]) {
  const mirrorX = (x) => (flipped ? 100 - x : x);
  const mirrorY = (y) => (flipped ? 100 - y : y);

  // Caso i: 1-4-2-3-1 con 3 y 4 por dentro chocando deliberadamente con #5 y #8 en Carril 3
  const colliding4231 = {
    nombre: '1-4-2-3-1 Laterales Invertidos',
    objetivo: 'Superioridad interior',
    fase: 'Creación',
    nivel: 'Profesional',
    descripcion: '1-4-2-3-1 con 3 y 4 a carriles internos',
    tacticalPrompt: '1-4-2-3-1 con 3 y 4 a carriles internos',
    materialesEnCancha: [],
    fotogramas: [
      {
        paso: 1,
        jugadores: [
          { dorsal: 1, nombre: 'A1', equipo: 'A', x: mirrorX(8), y: mirrorY(50) },
          // Laterales colisionando encima de #5 y #8
          { dorsal: 4, nombre: 'A4', equipo: 'A', x: mirrorX(30), y: mirrorY(56) },
          { dorsal: 2, nombre: 'A2', equipo: 'A', x: mirrorX(20), y: mirrorY(70) },
          { dorsal: 6, nombre: 'A6', equipo: 'A', x: mirrorX(20), y: mirrorY(30) },
          { dorsal: 3, nombre: 'A3', equipo: 'A', x: mirrorX(30), y: mirrorY(44) },
          // #5 y #8 mal alineados horizontalmente
          { dorsal: 5, nombre: 'A5', equipo: 'A', x: mirrorX(28), y: mirrorY(65) },
          { dorsal: 8, nombre: 'A8', equipo: 'A', x: mirrorX(35), y: mirrorY(35) },
          { dorsal: 10, nombre: 'A10', equipo: 'A', x: mirrorX(39), y: mirrorY(50) },
          { dorsal: 7, nombre: 'A7', equipo: 'A', x: mirrorX(42), y: mirrorY(88) },
          { dorsal: 11, nombre: 'A11', equipo: 'A', x: mirrorX(42), y: mirrorY(12) },
          { dorsal: 9, nombre: 'A9', equipo: 'A', x: mirrorX(46), y: mirrorY(50) },
        ],
        pelotas: [{ x: mirrorX(30), y: mirrorY(50) }],
        flechas: [],
        zonas: [],
      },
      {
        paso: 2,
        jugadores: [
          { dorsal: 1, nombre: 'A1', equipo: 'A', x: mirrorX(8), y: mirrorY(50) },
          { dorsal: 4, nombre: 'A4', equipo: 'A', x: mirrorX(33), y: mirrorY(56) },
          { dorsal: 2, nombre: 'A2', equipo: 'A', x: mirrorX(22), y: mirrorY(70) },
          { dorsal: 6, nombre: 'A6', equipo: 'A', x: mirrorX(22), y: mirrorY(30) },
          { dorsal: 3, nombre: 'A3', equipo: 'A', x: mirrorX(33), y: mirrorY(44) },
          { dorsal: 5, nombre: 'A5', equipo: 'A', x: mirrorX(30), y: mirrorY(65) },
          { dorsal: 8, nombre: 'A8', equipo: 'A', x: mirrorX(37), y: mirrorY(35) },
          { dorsal: 10, nombre: 'A10', equipo: 'A', x: mirrorX(41), y: mirrorY(50) },
          { dorsal: 7, nombre: 'A7', equipo: 'A', x: mirrorX(44), y: mirrorY(88) },
          { dorsal: 11, nombre: 'A11', equipo: 'A', x: mirrorX(44), y: mirrorY(12) },
          { dorsal: 9, nombre: 'A9', equipo: 'A', x: mirrorX(47), y: mirrorY(50) },
        ],
        pelotas: [{ x: mirrorX(39), y: mirrorY(50) }],
        flechas: [],
        zonas: [],
      },
    ],
  };
  const compiledInv4231 = compileAiScenarioToBoardState(colliding4231, {
    activePitchMode: 'f11_carriles',
    isPitchFlipped: flipped,
    allowedEquipmentTypes: ['pelota'],
  });
  assert.equal(compiledInv4231.frames.length, 2);
  for (const frame of compiledInv4231.frames) {
    assertMinOutfieldSeparation(frame.jugadores, `AI 1-4-2-3-1 Inv (flipped=${flipped}, step=${frame.paso})`);
    const byD = (d) => frame.jugadores.find((p) => p.dorsal === d);
    assert.equal(getTacticalLaneNumberForY(byD(5).y, flipped), 3);
    assert.equal(getTacticalLaneNumberForY(byD(8).y, flipped), 3);
    assert.equal(getTacticalLaneNumberForY(byD(4).y, flipped), 2);
    assert.equal(getTacticalLaneNumberForY(byD(3).y, flipped), 4);
    assert.equal(getTacticalLaneNumberForY(byD(7).y, flipped), 1);
    assert.equal(getTacticalLaneNumberForY(byD(11).y, flipped), 5);
  }
  assert.equal(
    compiledInv4231.frames[0].jugadores.find((p) => p.dorsal === 5).x,
    compiledInv4231.frames[0].jugadores.find((p) => p.dorsal === 8).x,
    `#5 y #8 deben quedar paralelos en 1-4-2-3-1 (flipped=${flipped})`
  );

  // Caso ii: 1-4-3-3 con laterales por dentro (#5 y #8 en Carril 3, #4 C2, #3 C4, #7 C1, #11 C5)
  const colliding433Fb = {
    ...colliding4231,
    nombre: '1-4-3-3 Laterales Invertidos',
    descripcion: 'Salida 1-4-3-3 con laterales por dentro',
    tacticalPrompt: '1-4-3-3 con laterales por dentro',
    fotogramas: [colliding4231.fotogramas[0]],
  };
  const compiled433Fb = compileAiScenarioToBoardState(colliding433Fb, {
    activePitchMode: 'f11_carriles',
    isPitchFlipped: flipped,
    allowedEquipmentTypes: ['pelota'],
  });
  const f0_433 = compiled433Fb.frames[0].jugadores;
  assertMinOutfieldSeparation(f0_433, `AI 1-4-3-3 Laterales por dentro (flipped=${flipped})`);
  assert.equal(getTacticalLaneNumberForY(f0_433.find((p) => p.dorsal === 5).y, flipped), 3);
  assert.equal(getTacticalLaneNumberForY(f0_433.find((p) => p.dorsal === 8).y, flipped), 3);
  assert.equal(getTacticalLaneNumberForY(f0_433.find((p) => p.dorsal === 4).y, flipped), 2);
  assert.equal(getTacticalLaneNumberForY(f0_433.find((p) => p.dorsal === 3).y, flipped), 4);
  assert.equal(getTacticalLaneNumberForY(f0_433.find((p) => p.dorsal === 7).y, flipped), 1);
  assert.equal(getTacticalLaneNumberForY(f0_433.find((p) => p.dorsal === 11).y, flipped), 5);

  // Caso iii: 1-3-4-3 validado con #5/#8 paralelos en C3 y #7/#11 cerrados a half-spaces
  const raw343 = {
    nombre: 'Ataque 3-4-3',
    objetivo: 'Juego interior y amplitud de carrileros',
    fase: 'Finalización',
    nivel: 'Profesional',
    descripcion: 'Sistema 1-3-4-3 con carrileros y doble cinco',
    tacticalPrompt: 'Arma un 1-3-4-3',
    materialesEnCancha: [],
    fotogramas: [
      {
        paso: 1,
        jugadores: [
          { dorsal: 1, nombre: 'A1', equipo: 'A', x: mirrorX(7), y: mirrorY(50) },
          { dorsal: 4, nombre: 'A4', equipo: 'A', x: mirrorX(22), y: mirrorY(70) },
          { dorsal: 2, nombre: 'A2', equipo: 'A', x: mirrorX(20), y: mirrorY(50) },
          { dorsal: 6, nombre: 'A6', equipo: 'A', x: mirrorX(22), y: mirrorY(30) },
          { dorsal: 10, nombre: 'A10', equipo: 'A', x: mirrorX(34), y: mirrorY(88) },
          { dorsal: 5, nombre: 'A5', equipo: 'A', x: mirrorX(29), y: mirrorY(72) },
          { dorsal: 8, nombre: 'A8', equipo: 'A', x: mirrorX(36), y: mirrorY(28) },
          { dorsal: 3, nombre: 'A3', equipo: 'A', x: mirrorX(34), y: mirrorY(12) },
          { dorsal: 7, nombre: 'A7', equipo: 'A', x: mirrorX(44), y: mirrorY(90) },
          { dorsal: 9, nombre: 'A9', equipo: 'A', x: mirrorX(46), y: mirrorY(50) },
          { dorsal: 11, nombre: 'A11', equipo: 'A', x: mirrorX(44), y: mirrorY(10) },
        ],
        pelotas: [],
        flechas: [],
        zonas: [],
      },
    ],
  };
  const compiled343 = compileAiScenarioToBoardState(raw343, {
    activePitchMode: 'f11_carriles',
    isPitchFlipped: flipped,
  });
  const f0_343 = compiled343.frames[0].jugadores;
  assertMinOutfieldSeparation(f0_343, `AI 1-3-4-3 (flipped=${flipped})`);
  assert.equal(getTacticalLaneNumberForY(f0_343.find((p) => p.dorsal === 5).y, flipped), 3);
  assert.equal(getTacticalLaneNumberForY(f0_343.find((p) => p.dorsal === 8).y, flipped), 3);
  assert.equal(
    f0_343.find((p) => p.dorsal === 5).x,
    f0_343.find((p) => p.dorsal === 8).x,
    `1-3-4-3 #5 y #8 deben alinearse en paralelo (flipped=${flipped})`
  );
  assert.equal(getTacticalLaneNumberForY(f0_343.find((p) => p.dorsal === 7).y, flipped), 2);
  assert.equal(getTacticalLaneNumberForY(f0_343.find((p) => p.dorsal === 11).y, flipped), 4);
}

// 10d. Inversión táctica incremental (7 y 11 / 3 y 4) conservando base, flechas, pelotas, zonas y Equipo B
const sys4231Template = BASE_TACTICAL_SYSTEMS.find((s) => s.esquema === '1-4-2-3-1');
for (const flippedVoice of [false, true]) {
  const basePlayersA = applySystemToTeam(sys4231Template, 'A', DEFAULT_SQUAD, 'f11_carriles', false, 'ARG');
  const basePlayersB = applySystemToTeam(sys4231Template, 'B', DEFAULT_SQUAD, 'f11_carriles', false, 'ARG').slice(0, 4);
  const rawSeed11 = sanitizeBoardState({
    ...createPristineBoardState(INITIAL_BOARD_STATE.teamAppearance, 'f11_carriles', 'animation'),
    equipment: [{ id: 'eq-p1', tipo: 'plato', x: 40, y: 20, color: '#facc15' }],
    frames: [
      {
        id: 'v10-f1',
        paso: 1,
        durationMs: 1100,
        jugadores: [...basePlayersA, ...basePlayersB],
        pelotas: [{ id: 'v10-ball1', x: 29, y: 57 }],
        flechas: [{ id: 'v10-arr1', tipo: 'pase', x1: 29, y1: 57, x2: 39, y2: 85, color: '#ffffff' }],
        zonas: [{ id: 'v10-zn1', forma: 'rect', x: 25, y: 40, width: 15, height: 20, color: '#38bdf8' }],
      },
      {
        id: 'v10-f2',
        paso: 2,
        durationMs: 1100,
        jugadores: [
          ...basePlayersA.map((p) => ({ ...p, id: `${p.id}-f2`, x: Math.min(48, p.x + 1.5) })),
          ...basePlayersB.map((p) => ({ ...p, id: `${p.id}-f2` })),
        ],
        pelotas: [{ id: 'v10-ball2', x: 40, y: 85 }],
        flechas: [],
        zonas: [],
      },
    ],
  });
  const seed11 = flippedVoice ? flipBoardState180(rawSeed11) : rawSeed11;

  // 1) 7 y 11 a carriles internos
  const cmdWingersIn = parseTacticalVoiceCommand('7 y 11 a carriles internos');
  assert.equal(cmdWingersIn.isIncrementalEdit, true);
  const afterWingersIn = synthesizeBoardFromVoiceTokens(cmdWingersIn, seed11);
  assert.equal(afterWingersIn.frames.length, 2);
  assert.equal(afterWingersIn.frames[0].flechas[0].id, 'v10-arr1');
  assert.equal(afterWingersIn.frames[0].zonas[0].id, 'v10-zn1');
  assert.equal(afterWingersIn.frames[0].pelotas[0].id, 'v10-ball1');
  assert.equal(
    getTacticalLaneNumberForY(afterWingersIn.frames[0].jugadores.find((p) => p.equipo === 'A' && p.dorsal === 7).y, flippedVoice),
    2
  );
  assert.equal(
    getTacticalLaneNumberForY(afterWingersIn.frames[0].jugadores.find((p) => p.equipo === 'A' && p.dorsal === 11).y, flippedVoice),
    4
  );
  // Equipo B y #9 sin cambios
  assert.equal(
    afterWingersIn.frames[0].jugadores.find((p) => p.equipo === 'A' && p.dorsal === 9).y,
    seed11.frames[0].jugadores.find((p) => p.equipo === 'A' && p.dorsal === 9).y
  );
  assert.deepEqual(
    afterWingersIn.frames[0].jugadores.filter((p) => p.equipo === 'B').map((p) => [p.x, p.y]),
    seed11.frames[0].jugadores.filter((p) => p.equipo === 'B').map((p) => [p.x, p.y])
  );

  // 2) 7 y 11 abiertos
  const cmdWingersOut = parseTacticalVoiceCommand('7 y 11 abiertos');
  const afterWingersOut = synthesizeBoardFromVoiceTokens(cmdWingersOut, afterWingersIn);
  assert.equal(
    getTacticalLaneNumberForY(afterWingersOut.frames[0].jugadores.find((p) => p.equipo === 'A' && p.dorsal === 7).y, flippedVoice),
    1
  );
  assert.equal(
    getTacticalLaneNumberForY(afterWingersOut.frames[0].jugadores.find((p) => p.equipo === 'A' && p.dorsal === 11).y, flippedVoice),
    5
  );

  // 3) 3 y 4 a carriles internos con Regla Anti-Colisión (#5/#8 siguen en C3, #4/#3 sin superponerse)
  const cmdFbIn = parseTacticalVoiceCommand('3 y 4 a carriles internos');
  assert.equal(cmdFbIn.isIncrementalEdit, true);
  const afterFbIn = synthesizeBoardFromVoiceTokens(cmdFbIn, afterWingersOut);
  assert.equal(afterFbIn.frames[0].flechas[0].id, 'v10-arr1');
  assert.equal(afterFbIn.frames[0].zonas[0].id, 'v10-zn1');
  for (const frame of afterFbIn.frames) {
    const teamA = frame.jugadores.filter((p) => p.equipo === 'A');
    assertMinOutfieldSeparation(teamA, `Voice 3 y 4 internos (flipped=${flippedVoice}, paso=${frame.paso})`);
    const fb4 = teamA.find((p) => p.dorsal === 4);
    const fb3 = teamA.find((p) => p.dorsal === 3);
    const mc5 = teamA.find((p) => p.dorsal === 5);
    const mc8 = teamA.find((p) => p.dorsal === 8);
    assert.equal(getTacticalLaneNumberForY(fb4.y, flippedVoice), 2);
    assert.equal(getTacticalLaneNumberForY(fb3.y, flippedVoice), 4);
    assert.equal(getTacticalLaneNumberForY(mc5.y, flippedVoice), 3);
    assert.equal(getTacticalLaneNumberForY(mc8.y, flippedVoice), 3);
  }
}

// 10e. Servidor (api/ai/generate.js) y Cliente (geminiService.ts): nomenclatura, intención y routing
assert.equal(apiGenerateHandler.resolveSystemCodeFromPrompt('Arma un 3-4-3 con presión alta'), '1-3-4-3');
assert.equal(apiGenerateHandler.resolveSystemCodeFromPrompt('1-3-4-2-1 contra 4-4-2'), '1-3-4-2-1');
const prompt1343Inv = apiGenerateHandler.buildTextPrompt(
  {
    prompt: '1-3-4-3 con 3 y 4 a carriles internos',
    pitchModeActual: 'f11_carriles',
    isPitchFlipped: false,
  },
  false,
  ['cono', 'pelota']
);
assert.ok(prompt1343Inv.includes('ANALIZADOR DE INTENCIÓN TÁCTICA ACTIVA'));
assert.ok(prompt1343Inv.includes('NOMENCLATURA EXACTA RECONOCIDA: "1-3-4-3"'));
assert.ok(prompt1343Inv.includes('doble cinco paralelo'));
assert.ok(prompt1343Inv.includes('REGLA ANTI-COLISIÓN'));

assert.equal(isIncrementalEditPrompt('3 y 4 a carriles internos'), true);
assert.equal(isIncrementalEditPrompt('7 y 11 abiertos'), true);
assert.equal(resolveClientAiModel({ prompt: '3 y 4 a carriles internos' }).modelId, 'gemini-3.5-flash');
assert.equal(apiGenerateHandler.resolveGeminiRouting({ prompt: '7 y 11 abiertos' }, false).model, 'gemini-3.5-flash');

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
