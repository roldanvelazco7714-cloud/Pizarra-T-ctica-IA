import {
  AnimationFrame,
  BoardState,
  PitchBall,
  PitchPlayer,
  TelemetryEntitySample,
  TelemetryPacket,
  TelemetrySourceKind,
} from '../types/tactical';
import { clampNormX, clampNormY } from '../utils/coordinates';
import { sanitizeBoardState } from './polygonValidation';

export const FIFA_PITCH_LENGTH_M = 105;
export const FIFA_PITCH_WIDTH_M = 68;

export interface TelemetryStreamAdapter {
  readonly source: TelemetrySourceKind;
  readonly isConnected: boolean;
  connect: (onPacket: (packet: TelemetryPacket) => void) => void;
  disconnect: () => void;
}

/**
 * Normalizes a raw GPS / optical / IMU sample (either metric meters or 0..100 normalized)
 * into deterministic tactical board coordinates (0..100).
 */
export function telemetrySampleToNormCoords(
  sample: TelemetryEntitySample,
  pitchLengthM = FIFA_PITCH_LENGTH_M,
  pitchWidthM = FIFA_PITCH_WIDTH_M
): { x: number; y: number } {
  if (sample.unit === 'normalized') {
    return {
      x: clampNormX(sample.x),
      y: clampNormY(sample.y),
    };
  }
  const safeLen = pitchLengthM > 0 ? pitchLengthM : FIFA_PITCH_LENGTH_M;
  const safeWidth = pitchWidthM > 0 ? pitchWidthM : FIFA_PITCH_WIDTH_M;
  return {
    x: clampNormX((sample.x / safeLen) * 100),
    y: clampNormY((sample.y / safeWidth) * 100),
  };
}

/**
 * Maps an incoming synchronous TelemetryPacket onto the active tactical frame
 * (or appends as a new keyframe when `mode === 'append-frame'`).
 * Preserves anchored entities and never corrupts existing zones.
 */
export function ingestTelemetryPacketToBoard(
  boardState: BoardState,
  packet: TelemetryPacket,
  mode: 'update-active' | 'append-frame' = 'update-active'
): BoardState {
  const activeFrame =
    boardState.frames[boardState.activeFrameIndex] || boardState.frames[0];
  if (!activeFrame) return boardState;

  const pitchLengthM = packet.pitchLengthM || FIFA_PITCH_LENGTH_M;
  const pitchWidthM = packet.pitchWidthM || FIFA_PITCH_WIDTH_M;

  const playerMap = new Map<string, PitchPlayer>(
    activeFrame.jugadores.map((p) => [p.id, { ...p }])
  );
  const ballMap = new Map<string, PitchBall>(
    activeFrame.pelotas.map((b) => [b.id, { ...b }])
  );

  for (const sample of packet.samples) {
    const { x, y } = telemetrySampleToNormCoords(sample, pitchLengthM, pitchWidthM);
    if (sample.kind === 'ball') {
      const existing = ballMap.get(sample.entityId);
      if (existing?.anchored) continue;
      ballMap.set(sample.entityId, {
        id: sample.entityId,
        x,
        y,
        anchored: existing?.anchored,
      });
    } else {
      const existing = playerMap.get(sample.entityId);
      if (existing?.anchored) continue;
      playerMap.set(sample.entityId, {
        id: sample.entityId,
        dorsal: sample.dorsal ?? existing?.dorsal ?? 0,
        nombre: sample.nombre ?? existing?.nombre ?? sample.entityId,
        posicion: existing?.posicion,
        equipo: sample.equipo ?? existing?.equipo ?? 'A',
        x,
        y,
        anchored: existing?.anchored,
      });
    }
  }

  const nextFrame: AnimationFrame = {
    ...activeFrame,
    id: mode === 'append-frame' ? `tel-frame-${packet.timestampMs}` : activeFrame.id,
    paso: mode === 'append-frame' ? boardState.frames.length + 1 : activeFrame.paso,
    jugadores: Array.from(playerMap.values()),
    pelotas: Array.from(ballMap.values()),
  };

  if (mode === 'append-frame') {
    const frames = [...boardState.frames, nextFrame];
    return sanitizeBoardState({
      ...boardState,
      boardMode: 'animation',
      frames,
      activeFrameIndex: frames.length - 1,
    });
  }

  const frames = boardState.frames.map((f, idx) =>
    idx === boardState.activeFrameIndex ? nextFrame : f
  );
  return sanitizeBoardState({
    ...boardState,
    frames,
  });
}

/**
 * Factory for a pluggable WebSocket / CustomEvent external tracking adapter.
 * Ready to bind live GPS, optical (TRACAB/Second Spectrum), or IMU endpoints.
 */
export function createExternalTelemetryAdapter(
  source: TelemetrySourceKind
): TelemetryStreamAdapter & { pushPacket: (packet: TelemetryPacket) => void } {
  let listener: ((packet: TelemetryPacket) => void) | null = null;
  let connected = false;

  return {
    source,
    get isConnected() {
      return connected;
    },
    connect(onPacket) {
      listener = onPacket;
      connected = true;
    },
    disconnect() {
      listener = null;
      connected = false;
    },
    pushPacket(packet: TelemetryPacket) {
      if (connected && listener) {
        listener(packet);
      }
    },
  };
}
