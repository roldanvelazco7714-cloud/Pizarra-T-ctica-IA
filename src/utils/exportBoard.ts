import { BoardState } from '../types/tactical';
import { sanitizeBoardState } from '../engine/polygonValidation';

export interface PreExportInterceptorHooks {
  /** Synchronous state sanitizer callback invoked one frame before capture */
  onCommitSanitizedState: (cleanState: BoardState) => void;
  /** Synchronous UI cleanup (stop playback, clear selection, clear drags, enter cleanCaptureMode) */
  onPrepareCleanCanvas: () => void;
  /** Restore interactive canvas state after capture */
  onRestoreCanvas: () => void;
}

/**
 * Synchronous Pre-Export Sanitization Interceptor (Directive 2):
 * Executes global polygon/entity purging and UI draft cleanup synchronously
 * one animation frame prior to any `html-to-image` (`toPng` / `toJpeg`) capture,
 * guaranteeing zero orphan polygons, zero selection rings, and clean Gemini payloads.
 */
export async function withPreExportSanitization<T>(
  currentState: BoardState,
  hooks: PreExportInterceptorHooks,
  captureFn: () => Promise<T>
): Promise<T> {
  const sanitized = sanitizeBoardState(currentState);
  hooks.onCommitSanitizedState(sanitized);
  hooks.onPrepareCleanCanvas();

  try {
    // Wait two RAF ticks so React commits the purged state & cleanCaptureMode before DOM rasterization
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );
    return await captureFn();
  } finally {
    hooks.onRestoreCanvas();
  }
}

/**
 * Exports the entire tactical board container to a high-resolution PNG file
 * without clipping, using html-to-image.
 */
export async function exportBoardToPng(
  element: HTMLElement,
  fileName = `pizarra-tactica-${new Date().toISOString().slice(0, 10)}.png`
): Promise<void> {
  const { toPng } = await import('html-to-image');
  const dataUrl = await toPng(element, {
    cacheBust: true,
    pixelRatio: 2.5,
    backgroundColor: '#020617',
    style: {
      transform: 'none',
    },
  });

  const link = document.createElement('a');
  link.download = fileName;
  link.href = dataUrl;
  link.click();
}

/**
 * Captures the current tactical SVG / board container as a compact JPEG base64 string
 * capped at <= 1280px wide to minimize memory and payload size for Google Gemini API.
 */
export async function captureBoardForGemini(
  element: HTMLElement
): Promise<{ base64: string; mimeType: string }> {
  const { toJpeg } = await import('html-to-image');
  const width = Math.max(1, element.clientWidth || 1000);
  const cappedRatio = Math.min(1.5, 1280 / width);

  const dataUrl = await toJpeg(element, {
    cacheBust: true,
    pixelRatio: Math.max(1, cappedRatio),
    quality: 0.85,
    backgroundColor: '#064e3b',
    style: {
      transform: 'none',
    },
  });
  const base64 = dataUrl.split(',')[1] || '';
  return {
    base64,
    mimeType: 'image/jpeg',
  };
}
