import { toJpeg, toPng } from 'html-to-image';

/**
 * Exports the entire tactical board container to a high-resolution PNG file
 * without clipping, using html-to-image.
 */
export async function exportBoardToPng(
  element: HTMLElement,
  fileName = `pizarra-tactica-${new Date().toISOString().slice(0, 10)}.png`
): Promise<void> {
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
