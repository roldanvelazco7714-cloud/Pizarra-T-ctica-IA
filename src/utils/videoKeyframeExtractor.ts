import type { UploadedVideoFrame } from '../services/geminiService';

export interface ExtractedVideoAnalysis {
  frames: UploadedVideoFrame[];
  previewUrl: string;
  durationSec: number;
  keyframeTimestampsSec: number[];
}

export interface KeyframeSelectionLimits {
  minFrames?: number;
  maxFrames?: number;
}

export const LONG_VIDEO_DURATION_THRESHOLD_SEC = 15;
export const LONG_VIDEO_EQUIDISTANT_FRAMES = 12;

const MAX_TOTAL_BASE64_BYTES = 2.6 * 1024 * 1024;
const PROBE_W = 96;
const PROBE_H = 54;

/**
 * Generates equidistant frame timestamps (e.g., 12 frames) spanning [2% .. 96%]
 * of a long drill video while staying inside safe seek bounds.
 */
export function buildEquidistantTimestamps(
  durationSec: number,
  frameCount: number = LONG_VIDEO_EQUIDISTANT_FRAMES
): number[] {
  const safeDuration =
    Number.isFinite(durationSec) && durationSec > 0.1 ? durationSec : 1;
  const count = Math.max(2, Math.min(20, Math.round(frameCount)));
  const start = safeDuration * 0.02;
  const end = Math.min(
    Math.max(start, safeDuration - 0.05),
    safeDuration * 0.96
  );
  const span = Math.max(0, end - start);
  const timestamps: number[] = [];

  for (let i = 0; i < count; i++) {
    const ratio = count === 1 ? 0 : i / (count - 1);
    timestamps.push(Number((start + ratio * span).toFixed(2)));
  }

  return timestamps;
}

/**
 * Computes a hybrid global + top-5 spatial-tile Mean Absolute Difference (0..255)
 * over an 8x6 grid so small moving entities (ball / individual players) on a
 * mostly static pitch register strong motion peaks.
 */
export function computeTileMotionScore(
  prevLuma: Uint8Array,
  currLuma: Uint8Array,
  width: number,
  height: number
): number {
  const len = Math.min(prevLuma.length, currLuma.length, width * height);
  if (len === 0 || width <= 0 || height <= 0) return 0;

  const cols = 8;
  const rows = 6;
  const tileCount = cols * rows;
  const tileSums = new Float64Array(tileCount);
  const tileCounts = new Uint32Array(tileCount);
  let globalSum = 0;

  for (let y = 0; y < height; y++) {
    const ty = Math.min(rows - 1, Math.floor((y * rows) / height));
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x;
      if (idx >= len) break;
      const diff = Math.abs(currLuma[idx] - prevLuma[idx]);
      globalSum += diff;
      const tx = Math.min(cols - 1, Math.floor((x * cols) / width));
      const tIdx = ty * cols + tx;
      tileSums[tIdx] += diff;
      tileCounts[tIdx] += 1;
    }
  }

  const globalMad = globalSum / len;
  const tileMads: number[] = [];
  for (let i = 0; i < tileCount; i++) {
    if (tileCounts[i] > 0) {
      tileMads.push(tileSums[i] / tileCounts[i]);
    }
  }
  tileMads.sort((a, b) => b - a);

  const topK = Math.min(5, tileMads.length);
  let topSum = 0;
  for (let i = 0; i < topK; i++) {
    topSum += tileMads[i];
  }
  const topTileMad = topK > 0 ? topSum / topK : 0;

  return Number((0.35 * globalMad + 0.65 * topTileMad).toFixed(3));
}

/**
 * Dynamically selects optimal keyframe indices based on motion peaks,
 * transition/settle inflections, and maximum quiet-gap coverage.
 * Eliminates arbitrary static frame counts.
 */
export function selectDynamicKeyframeIndices(
  timestampsSec: ReadonlyArray<number>,
  motionScores: ReadonlyArray<number>,
  durationSec: number,
  limits: KeyframeSelectionLimits = {}
): number[] {
  const n = timestampsSec.length;
  if (n === 0) return [];
  if (n === 1) return [0];

  const safeDuration =
    Number.isFinite(durationSec) && durationSec > 0
      ? durationSec
      : Math.max(0.5, (timestampsSec[n - 1] ?? 1) - (timestampsSec[0] ?? 0));

  const defaultMin = safeDuration >= 1 ? 3 : 2;
  const minFrames = Math.min(n, Math.max(2, limits.minFrames ?? defaultMin));
  const maxFrames = Math.min(n, Math.max(minFrames, limits.maxFrames ?? LONG_VIDEO_EQUIDISTANT_FRAMES));

  if (
    safeDuration > LONG_VIDEO_DURATION_THRESHOLD_SEC &&
    n >= LONG_VIDEO_EQUIDISTANT_FRAMES &&
    maxFrames >= LONG_VIDEO_EQUIDISTANT_FRAMES
  ) {
    const equidistant = new Set<number>();
    const target = LONG_VIDEO_EQUIDISTANT_FRAMES;
    for (let i = 0; i < target; i++) {
      equidistant.add(Math.round((i * (n - 1)) / (target - 1)));
    }
    return Array.from(equidistant).sort((a, b) => a - b);
  }

  const selected = new Set<number>([0, n - 1]);
  const minGapSec = Math.max(0.45, safeDuration / 14);
  const maxGapSec = Math.max(2.6, safeDuration / 4);

  const interiorScores: number[] = [];
  for (let i = 1; i < n; i++) {
    const score =
      typeof motionScores[i] === 'number' && Number.isFinite(motionScores[i])
        ? Math.max(0, motionScores[i])
        : 0;
    interiorScores.push(score);
  }

  const mean =
    interiorScores.length > 0
      ? interiorScores.reduce((acc, v) => acc + v, 0) / interiorScores.length
      : 0;
  const variance =
    interiorScores.length > 0
      ? interiorScores.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) /
        interiorScores.length
      : 0;
  const stdDev = Math.sqrt(variance);
  const adaptiveThreshold = Math.max(1.8, mean + 0.35 * stdDev);

  const candidates: Array<{ idx: number; priority: number }> = [];
  for (let i = 1; i < n - 1; i++) {
    const cur = motionScores[i] ?? 0;
    const prev = motionScores[i - 1] ?? 0;
    const next = motionScores[i + 1] ?? 0;

    const isLocalPeak = cur >= adaptiveThreshold && cur >= prev && cur >= next;
    const isTransitionEdge =
      cur >= adaptiveThreshold * 0.8 &&
      (Math.abs(cur - prev) >= adaptiveThreshold * 0.35 ||
        Math.abs(next - cur) >= adaptiveThreshold * 0.35);

    if (isLocalPeak) {
      candidates.push({ idx: i, priority: cur * 1.25 });
    } else if (isTransitionEdge) {
      candidates.push({ idx: i, priority: cur });
    }
  }

  candidates.sort((a, b) => b.priority - a.priority);

  const fitsMinGap = (idx: number, minGap: number): boolean => {
    const t = timestampsSec[idx];
    for (const existing of selected) {
      if (Math.abs(timestampsSec[existing] - t) < minGap) {
        return false;
      }
    }
    return true;
  };

  for (const cand of candidates) {
    if (selected.size >= maxFrames) break;
    if (fitsMinGap(cand.idx, minGapSec)) {
      selected.add(cand.idx);
    }
  }

  // Fill any overly long quiet gaps exceeding maxGapSec
  let filledGap = true;
  while (filledGap && selected.size < maxFrames) {
    filledGap = false;
    const sorted = Array.from(selected).sort((a, b) => a - b);
    for (let s = 0; s < sorted.length - 1; s++) {
      const a = sorted[s];
      const b = sorted[s + 1];
      if (b - a <= 1) continue;
      const gap = timestampsSec[b] - timestampsSec[a];
      if (gap > maxGapSec) {
        const midTime = (timestampsSec[a] + timestampsSec[b]) / 2;
        let bestIdx = -1;
        let bestRank = -Infinity;
        for (let k = a + 1; k < b; k++) {
          if (!fitsMinGap(k, minGapSec * 0.6)) continue;
          const motion = motionScores[k] ?? 0;
          const distPenalty = Math.abs(timestampsSec[k] - midTime) / Math.max(0.1, gap);
          const rank = motion - distPenalty * 2;
          if (rank > bestRank) {
            bestRank = rank;
            bestIdx = k;
          }
        }
        if (bestIdx !== -1) {
          selected.add(bestIdx);
          filledGap = true;
          break;
        }
      }
    }
  }

  // Ensure minimum frames on short clips
  while (selected.size < minFrames && selected.size < n) {
    let bestIdx = -1;
    let bestScore = -Infinity;
    for (let i = 1; i < n - 1; i++) {
      if (selected.has(i)) continue;
      let nearestGap = Infinity;
      for (const existing of selected) {
        nearestGap = Math.min(
          nearestGap,
          Math.abs(timestampsSec[i] - timestampsSec[existing])
        );
      }
      const score = nearestGap * 10 + (motionScores[i] ?? 0);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    selected.add(bestIdx);
  }

  return Array.from(selected).sort((a, b) => a - b);
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function rgbaToLuma(rgba: Uint8ClampedArray): Uint8Array {
  const pixelCount = Math.floor(rgba.length / 4);
  const luma = new Uint8Array(pixelCount);
  for (let i = 0; i < pixelCount; i++) {
    const p = i * 4;
    // BT.601 integer approximation
    luma[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  }
  return luma;
}

function estimateBase64Bytes(frames: ReadonlyArray<UploadedVideoFrame>): number {
  return frames.reduce((acc, f) => acc + f.base64.length, 0);
}

/**
 * Two-pass motion-adaptive video keyframe extractor:
 * 1. Lightweight 96x54 grayscale probe pass to compute spatial-tile motion scores.
 * 2. Selects dynamic keyframe timestamps via `selectDynamicKeyframeIndices`.
 * 3. Encodes crisp JPEG frames only at selected timestamps within Vercel payload budget.
 */
export async function extractDynamicVideoKeyframes(
  file: File
): Promise<ExtractedVideoAnalysis> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;

  const probeCanvas = document.createElement('canvas');
  const captureCanvas = document.createElement('canvas');

  const waitForEvent = (eventName: string, timeoutMs: number): Promise<void> =>
    new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        cleanup();
        reject(
          new Error('Tiempo de espera agotado al procesar los fotogramas del video.')
        );
      }, timeoutMs);

      const onSuccess = () => {
        cleanup();
        resolve();
      };

      const onError = () => {
        cleanup();
        reject(
          new Error('El navegador no pudo decodificar este formato de video.')
        );
      };

      const cleanup = () => {
        window.clearTimeout(timer);
        video.removeEventListener(eventName, onSuccess);
        video.removeEventListener('error', onError);
      };

      video.addEventListener(eventName, onSuccess, { once: true });
      video.addEventListener('error', onError, { once: true });
    });

  try {
    await waitForEvent('loadeddata', 12000);
    const rawDuration = video.duration;
    const durationSec =
      Number.isFinite(rawDuration) && rawDuration > 0.1 ? rawDuration : 1;

    const videoW = Math.max(1, video.videoWidth || 640);
    const videoH = Math.max(1, video.videoHeight || 360);

    let keyframeTimestampsSec: number[];

    if (durationSec > LONG_VIDEO_DURATION_THRESHOLD_SEC) {
      // Videos > 15s: sample 12 equidistant frames across the full drill timeline
      keyframeTimestampsSec = buildEquidistantTimestamps(
        durationSec,
        LONG_VIDEO_EQUIDISTANT_FRAMES
      );
    } else {
      // Phase 1: Lightweight probe pass at 96x54 for <= 15s clips
      probeCanvas.width = PROBE_W;
      probeCanvas.height = PROBE_H;
      const probeCtx = probeCanvas.getContext('2d', {
        alpha: false,
        willReadFrequently: true,
      });
      if (!probeCtx) {
        throw new Error('No se pudo inicializar el analizador de movimiento del video.');
      }

      const probeCount =
        durationSec < 0.8
          ? 4
          : Math.max(8, Math.min(28, Math.round(durationSec * 2.2)));

      const probeTimestamps: number[] = [];
      const motionScores: number[] = [];
      let prevLuma: Uint8Array | null = null;

      for (let i = 0; i < probeCount; i++) {
        const ratio = probeCount === 1 ? 0 : i / (probeCount - 1);
        const t = Math.min(
          Math.max(0, durationSec - 0.05),
          durationSec * (0.02 + ratio * 0.94)
        );
        video.currentTime = t;
        await waitForEvent('seeked', 5000);

        probeCtx.fillStyle = '#020617';
        probeCtx.fillRect(0, 0, PROBE_W, PROBE_H);
        probeCtx.drawImage(video, 0, 0, PROBE_W, PROBE_H);
        const imgData = probeCtx.getImageData(0, 0, PROBE_W, PROBE_H);
        const currLuma = rgbaToLuma(imgData.data);

        probeTimestamps.push(Number(t.toFixed(2)));
        if (prevLuma) {
          motionScores.push(
            computeTileMotionScore(prevLuma, currLuma, PROBE_W, PROBE_H)
          );
        } else {
          motionScores.push(0);
        }
        prevLuma = currLuma;

        if (i % 4 === 3) {
          await yieldToMainThread();
        }
      }

      // Phase 2: Dynamic keyframe selection
      const selectedIndices = selectDynamicKeyframeIndices(
        probeTimestamps,
        motionScores,
        durationSec
      );
      keyframeTimestampsSec = selectedIndices.map((idx) => probeTimestamps[idx]);
    }

    // Phase 3: Crisp capture only at selected keyframe timestamps (Vercel payload safe)
    const maxDim =
      keyframeTimestampsSec.length >= 10
        ? 576
        : keyframeTimestampsSec.length > 8
          ? 640
          : 768;
    const scale = Math.min(1, maxDim / Math.max(videoW, videoH));
    const targetW = Math.max(1, Math.round(videoW * scale));
    const targetH = Math.max(1, Math.round(videoH * scale));

    captureCanvas.width = targetW;
    captureCanvas.height = targetH;
    const capCtx = captureCanvas.getContext('2d', { alpha: false });
    if (!capCtx) {
      throw new Error('No se pudo inicializar el lienzo para muestrear el video.');
    }

    const captureAtQuality = async (quality: number): Promise<UploadedVideoFrame[]> => {
      const captured: UploadedVideoFrame[] = [];
      for (let i = 0; i < keyframeTimestampsSec.length; i++) {
        const ts = keyframeTimestampsSec[i];
        video.currentTime = ts;
        await waitForEvent('seeked', 5000);

        capCtx.fillStyle = '#020617';
        capCtx.fillRect(0, 0, targetW, targetH);
        capCtx.drawImage(video, 0, 0, targetW, targetH);

        const dataUrl = captureCanvas.toDataURL('image/jpeg', quality);
        const base64 = dataUrl.split(',')[1] || '';
        if (base64) {
          captured.push({
            base64,
            mimeType: 'image/jpeg',
            timestampSec: ts,
          });
        }
        await yieldToMainThread();
      }
      return captured;
    };

    const qualityCascade =
      keyframeTimestampsSec.length >= 10
        ? [0.68, 0.56, 0.45, 0.36]
        : [0.72, 0.6, 0.5];
    let frames = await captureAtQuality(qualityCascade[0]);
    for (let q = 1; q < qualityCascade.length; q++) {
      if (estimateBase64Bytes(frames) <= MAX_TOTAL_BASE64_BYTES) {
        break;
      }
      frames = await captureAtQuality(qualityCascade[q]);
    }

    if (frames.length === 0) {
      throw new Error('No se pudieron extraer fotogramas del video seleccionado.');
    }

    return {
      frames,
      previewUrl: objectUrl,
      durationSec: Number(durationSec.toFixed(2)),
      keyframeTimestampsSec: frames.map((f) => f.timestampSec),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  } finally {
    video.removeAttribute('src');
    video.load();
    probeCanvas.width = 0;
    probeCanvas.height = 0;
    captureCanvas.width = 0;
    captureCanvas.height = 0;
  }
}
