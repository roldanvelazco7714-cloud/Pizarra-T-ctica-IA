import {
  BoardState,
  SavedExercise,
  SquadPlayer,
  TacticalSystem,
  TeamAppearance,
} from '../types/tactical';
import { applySystemToTeam, parseFormationString } from '../utils/formations';

export const DEFAULT_TEAM_APPEARANCE: TeamAppearance = {
  nombreA: 'Equipo A',
  colorA: '#2563eb', // blue-600
  colorTextoA: '#ffffff',
  nombreB: 'Equipo B',
  colorB: '#dc2626', // red-600
  colorTextoB: '#ffffff',
};

export const DEFAULT_STAFF_A: SquadPlayer[] = [
  { id: 'A-DT1', dorsal: 0, sigla: 'DT1', nombre: 'Entrenador 1', posicion: 'DT1', equipo: 'A', esTitular: false, rolEntidad: 'staff' },
  { id: 'A-DT2', dorsal: 0, sigla: 'DT2', nombre: 'Entrenador 2', posicion: 'DT2', equipo: 'A', esTitular: false, rolEntidad: 'staff' },
  { id: 'A-PF', dorsal: 0, sigla: 'PF', nombre: 'Preparador Físico', posicion: 'PF', equipo: 'A', esTitular: false, rolEntidad: 'staff' },
];

export const DEFAULT_STAFF_B: SquadPlayer[] = [
  { id: 'B-DT1', dorsal: 0, sigla: 'DT1', nombre: 'Entrenador 1', posicion: 'DT1', equipo: 'B', esTitular: false, rolEntidad: 'staff' },
  { id: 'B-DT2', dorsal: 0, sigla: 'DT2', nombre: 'Entrenador 2', posicion: 'DT2', equipo: 'B', esTitular: false, rolEntidad: 'staff' },
  { id: 'B-PF', dorsal: 0, sigla: 'PF', nombre: 'Preparador Físico', posicion: 'PF', equipo: 'B', esTitular: false, rolEntidad: 'staff' },
];

export const DEFAULT_SQUAD: SquadPlayer[] = [
  // Equipo A (11 Titulares + 4 Suplentes — Nomenclatura Genérica 1..15)
  { id: 'A1', dorsal: 1, nombre: 'Jugador 1', posicion: 'ARQ', equipo: 'A', esTitular: true, rolEntidad: 'jugador' },
  { id: 'A2', dorsal: 2, nombre: 'Jugador 2', posicion: 'DFC', equipo: 'A', esTitular: true, rolEntidad: 'jugador' },
  { id: 'A3', dorsal: 3, nombre: 'Jugador 3', posicion: 'LI', equipo: 'A', esTitular: true, rolEntidad: 'jugador' },
  { id: 'A4', dorsal: 4, nombre: 'Jugador 4', posicion: 'LD', equipo: 'A', esTitular: true, rolEntidad: 'jugador' },
  { id: 'A5', dorsal: 5, nombre: 'Jugador 5', posicion: 'MCD', equipo: 'A', esTitular: true, rolEntidad: 'jugador' },
  { id: 'A6', dorsal: 6, nombre: 'Jugador 6', posicion: 'DFC', equipo: 'A', esTitular: true, rolEntidad: 'jugador' },
  { id: 'A7', dorsal: 7, nombre: 'Jugador 7', posicion: 'ED', equipo: 'A', esTitular: true, rolEntidad: 'jugador' },
  { id: 'A8', dorsal: 8, nombre: 'Jugador 8', posicion: 'MC', equipo: 'A', esTitular: true, rolEntidad: 'jugador' },
  { id: 'A9', dorsal: 9, nombre: 'Jugador 9', posicion: 'DC', equipo: 'A', esTitular: true, rolEntidad: 'jugador' },
  { id: 'A10', dorsal: 10, nombre: 'Jugador 10', posicion: 'MCO', equipo: 'A', esTitular: true, rolEntidad: 'jugador' },
  { id: 'A11', dorsal: 11, nombre: 'Jugador 11', posicion: 'EI', equipo: 'A', esTitular: true, rolEntidad: 'jugador' },
  { id: 'A12', dorsal: 12, nombre: 'Jugador 12', posicion: 'ARQ', equipo: 'A', esTitular: false, rolEntidad: 'jugador' },
  { id: 'A13', dorsal: 13, nombre: 'Jugador 13', posicion: 'MC', equipo: 'A', esTitular: false, rolEntidad: 'jugador' },
  { id: 'A14', dorsal: 14, nombre: 'Jugador 14', posicion: 'EI', equipo: 'A', esTitular: false, rolEntidad: 'jugador' },
  { id: 'A15', dorsal: 15, nombre: 'Jugador 15', posicion: 'DC', equipo: 'A', esTitular: false, rolEntidad: 'jugador' },
  ...DEFAULT_STAFF_A,

  // Equipo B / Rival (11 Titulares + 2 Suplentes + Cuerpo Técnico — Numeración Argentina)
  { id: 'B1', dorsal: 1, nombre: 'Rival 1', posicion: 'ARQ', equipo: 'B', esTitular: true, rolEntidad: 'jugador' },
  { id: 'B2', dorsal: 2, nombre: 'Rival 2', posicion: 'DFC', equipo: 'B', esTitular: true, rolEntidad: 'jugador' },
  { id: 'B3', dorsal: 3, nombre: 'Rival 3', posicion: 'LI', equipo: 'B', esTitular: true, rolEntidad: 'jugador' },
  { id: 'B4', dorsal: 4, nombre: 'Rival 4', posicion: 'LD', equipo: 'B', esTitular: true, rolEntidad: 'jugador' },
  { id: 'B5', dorsal: 5, nombre: 'Rival 5', posicion: 'MCD', equipo: 'B', esTitular: true, rolEntidad: 'jugador' },
  { id: 'B6', dorsal: 6, nombre: 'Rival 6', posicion: 'DFC', equipo: 'B', esTitular: true, rolEntidad: 'jugador' },
  { id: 'B7', dorsal: 7, nombre: 'Rival 7', posicion: 'ED', equipo: 'B', esTitular: true, rolEntidad: 'jugador' },
  { id: 'B8', dorsal: 8, nombre: 'Rival 8', posicion: 'MC', equipo: 'B', esTitular: true, rolEntidad: 'jugador' },
  { id: 'B9', dorsal: 9, nombre: 'Rival 9', posicion: 'DC', equipo: 'B', esTitular: true, rolEntidad: 'jugador' },
  { id: 'B10', dorsal: 10, nombre: 'Rival 10', posicion: 'MCO', equipo: 'B', esTitular: true, rolEntidad: 'jugador' },
  { id: 'B11', dorsal: 11, nombre: 'Rival 11', posicion: 'EI', equipo: 'B', esTitular: true, rolEntidad: 'jugador' },
  { id: 'B12', dorsal: 15, nombre: 'Rival 15', posicion: 'MC', equipo: 'B', esTitular: false, rolEntidad: 'jugador' },
  { id: 'B13', dorsal: 19, nombre: 'Rival 19', posicion: 'DC', equipo: 'B', esTitular: false, rolEntidad: 'jugador' },
  ...DEFAULT_STAFF_B,
];

export const BASE_TACTICAL_SYSTEMS: TacticalSystem[] = [
  // Fútbol 11
  {
    id: 'sys-f11-1433',
    nombre: '1-4-3-3 Clásico',
    esquema: '1-4-3-3',
    modalidad: 'f11',
    esPersonalizado: false,
    numberingStyle: 'ARG',
    posiciones: parseFormationString('1-4-3-3', 'f11', {
      systemModalidad: 'f11',
      numberingStyle: 'ARG',
    }),
  },
  {
    id: 'sys-f11-1442',
    nombre: '1-4-4-2 Equilibrado',
    esquema: '1-4-4-2',
    modalidad: 'f11',
    esPersonalizado: false,
    numberingStyle: 'ARG',
    posiciones: parseFormationString('1-4-4-2', 'f11', {
      systemModalidad: 'f11',
      numberingStyle: 'ARG',
    }),
  },
  {
    id: 'sys-f11-14231',
    nombre: '1-4-2-3-1 Doble Pivote',
    esquema: '1-4-2-3-1',
    modalidad: 'f11',
    esPersonalizado: false,
    numberingStyle: 'ARG',
    posiciones: parseFormationString('1-4-2-3-1', 'f11', {
      systemModalidad: 'f11',
      numberingStyle: 'ARG',
    }),
  },
  {
    id: 'sys-f11-1352',
    nombre: '1-3-5-2 Carrileros',
    esquema: '1-3-5-2',
    modalidad: 'f11',
    esPersonalizado: false,
    numberingStyle: 'ARG',
    posiciones: parseFormationString('1-3-5-2', 'f11', {
      systemModalidad: 'f11',
      numberingStyle: 'ARG',
    }),
  },
  {
    id: 'sys-f11-1343',
    nombre: '1-3-4-3 Ofensivo',
    esquema: '1-3-4-3',
    modalidad: 'f11',
    esPersonalizado: false,
    numberingStyle: 'ARG',
    posiciones: parseFormationString('1-3-4-3', 'f11', {
      systemModalidad: 'f11',
      numberingStyle: 'ARG',
    }),
  },
  {
    id: 'sys-f11-13421',
    nombre: '1-3-4-2-1 Carrileros',
    esquema: '1-3-4-2-1',
    modalidad: 'f11',
    esPersonalizado: false,
    numberingStyle: 'ARG',
    posiciones: parseFormationString('1-3-4-2-1', 'f11', {
      systemModalidad: 'f11',
      numberingStyle: 'ARG',
    }),
  },
  {
    id: 'sys-f11-1532',
    nombre: '1-5-3-2 Bloque Bajo',
    esquema: '1-5-3-2',
    modalidad: 'f11',
    esPersonalizado: false,
    numberingStyle: 'ARG',
    posiciones: parseFormationString('1-5-3-2', 'f11', {
      systemModalidad: 'f11',
      numberingStyle: 'ARG',
    }),
  },
  {
    id: 'sys-f11-14141',
    nombre: '1-4-1-4-1 Pressing',
    esquema: '1-4-1-4-1',
    modalidad: 'f11',
    esPersonalizado: false,
    numberingStyle: 'ARG',
    posiciones: parseFormationString('1-4-1-4-1', 'f11', {
      systemModalidad: 'f11',
      numberingStyle: 'ARG',
    }),
  },

  // Fútbol 9
  {
    id: 'sys-f9-1332',
    nombre: 'F9: 1-3-3-2',
    esquema: '1-3-3-2',
    modalidad: 'f9',
    esPersonalizado: false,
    numberingStyle: 'ARG',
    posiciones: parseFormationString('1-3-3-2', 'f9', {
      systemModalidad: 'f9',
      numberingStyle: 'ARG',
    }),
  },
  {
    id: 'sys-f9-1323',
    nombre: 'F9: 1-3-2-3 Ofensivo',
    esquema: '1-3-2-3',
    modalidad: 'f9',
    esPersonalizado: false,
    numberingStyle: 'ARG',
    posiciones: parseFormationString('1-3-2-3', 'f9', {
      systemModalidad: 'f9',
      numberingStyle: 'ARG',
    }),
  },
  {
    id: 'sys-f9-1242',
    nombre: 'F9: 1-2-4-2 Amplitud',
    esquema: '1-2-4-2',
    modalidad: 'f9',
    esPersonalizado: false,
    numberingStyle: 'ARG',
    posiciones: parseFormationString('1-2-4-2', 'f9', {
      systemModalidad: 'f9',
      numberingStyle: 'ARG',
    }),
  },
  {
    id: 'sys-f9-1341',
    nombre: 'F9: 1-3-4-1 Rombo',
    esquema: '1-3-4-1',
    modalidad: 'f9',
    esPersonalizado: false,
    numberingStyle: 'ARG',
    posiciones: parseFormationString('1-3-4-1', 'f9', {
      systemModalidad: 'f9',
      numberingStyle: 'ARG',
    }),
  },
  {
    id: 'sys-f9-12321',
    nombre: 'F9: 1-2-3-2-1 Pirámide',
    esquema: '1-2-3-2-1',
    modalidad: 'f9',
    esPersonalizado: false,
    numberingStyle: 'ARG',
    posiciones: parseFormationString('1-2-3-2-1', 'f9', {
      systemModalidad: 'f9',
      numberingStyle: 'ARG',
    }),
  },
];

export const INITIAL_BOARD_STATE: BoardState = {
  pitchMode: 'f11',
  isPitchFlipped: false,
  showPlayerNames: false,
  equipment: [],
  teamAppearance: DEFAULT_TEAM_APPEARANCE,
  activeFrameIndex: 0,
  frames: [
    {
      id: 'frame-1',
      paso: 1,
      jugadores: applySystemToTeam(
        BASE_TACTICAL_SYSTEMS[0],
        'A',
        DEFAULT_SQUAD,
        'f11',
        false,
        'ARG'
      ),
      pelotas: [{ id: 'ball-1', x: 12, y: 50 }],
      flechas: [],
      zonas: [],
    },
  ],
};

export const STARTER_LIBRARY_EXERCISES: SavedExercise[] = [
  {
    id: 'lib-sample-salida',
    titulo: 'Salida de Balón 1-4-3-3 vs Presión Alta',
    fechaCreacion: '2026-12-01',
    modalidad: 'f11',
    origen: 'manual',
    metodologia: {
      objetivoPrincipal: 'Superar la primera línea de presión mediante hombre libre en pasillo central o lateral.',
      organizacion: 'Equipo A (azul) inicia desde saque de meta frente a bloque alto de 6 atacantes rivales (rojo).',
      materiales: ['6 platos chinos para delimitar zona de iniciación', '2 arcos móviles en mitad de cancha', '4 balones'],
      reglasDeProvocacion: [
        'Máximo 2 toques en zona de iniciación.',
        'Gol en arco móvil tras superar línea media vale 2 puntos.',
      ],
      consignasClaves: [
        'Perfilación corporal abierta antes de recibir.',
        'Atracción del central para liberar al pivote o lateral contrario.',
      ],
      duracionSugerida: '2 bloques de 10 minutos (2 min pausa hidratación)',
    },
    boardSnapshot: {
      pitchMode: 'f11',
      teamAppearance: DEFAULT_TEAM_APPEARANCE,
      equipment: [
        { id: 'eq-1', tipo: 'plato', x: 35, y: 12, color: '#facc15' },
        { id: 'eq-2', tipo: 'plato', x: 35, y: 88, color: '#facc15' },
        { id: 'eq-3', tipo: 'arco', x: 64, y: 24, color: '#ffffff', rotation: 90 },
        { id: 'eq-4', tipo: 'arco', x: 64, y: 76, color: '#ffffff', rotation: 90 },
      ],
      activeFrameIndex: 0,
      frames: [
        {
          id: 'sf-1',
          paso: 1,
          jugadores: [
            { id: 'A1', dorsal: 1, nombre: 'Martín', equipo: 'A', x: 7, y: 50 },
            { id: 'A3', dorsal: 2, nombre: 'Gómez', equipo: 'A', x: 16, y: 65 },
            { id: 'A4', dorsal: 6, nombre: 'Silva', equipo: 'A', x: 16, y: 35 },
            { id: 'A2', dorsal: 4, nombre: 'López', equipo: 'A', x: 26, y: 85 },
            { id: 'A5', dorsal: 3, nombre: 'Acuña', equipo: 'A', x: 26, y: 15 },
            { id: 'A6', dorsal: 5, nombre: 'Paredes', equipo: 'A', x: 28, y: 50 },
            { id: 'A7', dorsal: 8, nombre: 'Enzo', equipo: 'A', x: 40, y: 68 },
            { id: 'A8', dorsal: 10, nombre: 'Messi', equipo: 'A', x: 40, y: 32 },
            { id: 'B10', dorsal: 9, nombre: 'Rival 9', equipo: 'B', x: 26, y: 58 },
            { id: 'B9', dorsal: 7, nombre: 'Rival 7', equipo: 'B', x: 30, y: 78 },
            { id: 'B11', dorsal: 11, nombre: 'Rival 11', equipo: 'B', x: 30, y: 24 },
            { id: 'B8', dorsal: 10, nombre: 'Rival 10', equipo: 'B', x: 38, y: 48 },
          ],
          pelotas: [{ id: 'sb-1', x: 10, y: 50 }],
          flechas: [
            { id: 'sa-1', tipo: 'pase', x1: 10, y1: 50, x2: 16, y2: 37, color: '#ffffff' },
            { id: 'sa-2', tipo: 'movimiento', x1: 28, y1: 50, x2: 33, y2: 38, color: '#facc15' },
          ],
          zonas: [],
        },
        {
          id: 'sf-2',
          paso: 2,
          jugadores: [
            { id: 'A1', dorsal: 1, nombre: 'Martín', equipo: 'A', x: 9, y: 45 },
            { id: 'A3', dorsal: 2, nombre: 'Gómez', equipo: 'A', x: 18, y: 68 },
            { id: 'A4', dorsal: 6, nombre: 'Silva', equipo: 'A', x: 19, y: 31 },
            { id: 'A2', dorsal: 4, nombre: 'López', equipo: 'A', x: 34, y: 86 },
            { id: 'A5', dorsal: 3, nombre: 'Acuña', equipo: 'A', x: 34, y: 14 },
            { id: 'A6', dorsal: 5, nombre: 'Paredes', equipo: 'A', x: 33, y: 39 },
            { id: 'A7', dorsal: 8, nombre: 'Enzo', equipo: 'A', x: 46, y: 63 },
            { id: 'A8', dorsal: 10, nombre: 'Messi', equipo: 'A', x: 48, y: 29 },
            { id: 'B10', dorsal: 9, nombre: 'Rival 9', equipo: 'B', x: 23, y: 38 },
            { id: 'B9', dorsal: 7, nombre: 'Rival 7', equipo: 'B', x: 32, y: 64 },
            { id: 'B11', dorsal: 11, nombre: 'Rival 11', equipo: 'B', x: 29, y: 19 },
            { id: 'B8', dorsal: 10, nombre: 'Rival 10', equipo: 'B', x: 36, y: 41 },
          ],
          pelotas: [{ id: 'sb-1', x: 21, y: 30 }],
          flechas: [
            { id: 'sa-3', tipo: 'pase', x1: 21, y1: 30, x2: 33, y2: 16, color: '#ffffff' },
            { id: 'sa-4', tipo: 'pase', x1: 33, y1: 16, x2: 46, y2: 28, color: '#38bdf8' },
          ],
          zonas: [],
        },
      ],
    },
  },
];
