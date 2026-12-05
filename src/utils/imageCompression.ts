import { SquadPlayer } from '../types/tactical';

export interface CompressedPhotoResult {
  dataUrl: string;
  byteSize: number;
  width: number;
  height: number;
}

/**
 * Validates that a data URL is a safe raster image format supported across Canvas, SVG, jsPDF, and PPTX.
 */
export function isValidImageDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(value.trim())
  );
}

/**
 * Compresses and center-crops a player photo file on the client using an offscreen canvas
 * (max 256x256px, JPEG quality 0.75) before persisting to localStorage.
 */
export async function compressPlayerPhotoFile(
  file: File,
  maxSize = 256,
  quality = 0.75
): Promise<CompressedPhotoResult> {
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error('Selecciona un archivo de imagen válido (JPG, PNG o WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('No se pudo decodificar la imagen seleccionada.'));
      image.src = objectUrl;
    });

    const srcW = Math.max(1, img.naturalWidth || img.width);
    const srcH = Math.max(1, img.naturalHeight || img.height);
    const cropSize = Math.min(srcW, srcH);
    const cropX = Math.floor((srcW - cropSize) / 2);
    const cropY = Math.floor((srcH - cropSize) / 2);
    const targetSize = Math.max(64, Math.min(maxSize, cropSize));

    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo inicializar el lienzo de compresión.');
    }

    ctx.save();
    ctx.setLineDash([]);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, targetSize, targetSize);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, cropX, cropY, cropSize, cropSize, 0, 0, targetSize, targetSize);
    ctx.restore();

    const clampedQuality = Math.max(0.4, Math.min(0.92, quality));
    const dataUrl = canvas.toDataURL('image/jpeg', clampedQuality);
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      throw new Error('No se pudo comprimir la foto del jugador.');
    }

    const base64Part = dataUrl.split(',')[1] || '';
    const byteSize = Math.round((base64Part.length * 3) / 4);

    return {
      dataUrl,
      byteSize,
      width: targetSize,
      height: targetSize,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Builds a lightweight ID -> base64 photo map from the squad so animation keyframes
 * do not duplicate heavy image payloads in localStorage.
 */
export function buildPlayerPhotoMap(squad: ReadonlyArray<SquadPlayer>): Record<string, string> {
  const map: Record<string, string> = {};
  for (const player of squad) {
    if (player.rolEntidad !== 'staff' && isValidImageDataUrl(player.fotoDataUrl)) {
      map[player.id] = player.fotoDataUrl;
    }
  }
  return map;
}

/**
 * Preloads all player avatar data URLs into HTMLImageElements concurrently so
 * deterministic Canvas 2D exports (PDF, Video, PPTX) render player photos synchronously.
 */
export async function preloadAvatarImages(
  photoMap: Readonly<Record<string, string>>
): Promise<Map<string, HTMLImageElement>> {
  const entries = Object.entries(photoMap).filter(([, url]) => isValidImageDataUrl(url));
  const result = new Map<string, HTMLImageElement>();
  if (entries.length === 0) return result;

  await Promise.all(
    entries.map(
      ([playerId, url]) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            if (img.naturalWidth > 0) {
              result.set(playerId, img);
            }
            resolve();
          };
          img.onerror = () => resolve();
          img.src = url;
        })
    )
  );

  return result;
}

/**
 * Computes Body Mass Index (BMI) rounded to 1 decimal when weight (kg) and height (cm) are valid.
 */
export function computeBmi(pesoKg?: number, alturaCm?: number): number | null {
  if (
    typeof pesoKg !== 'number' ||
    typeof alturaCm !== 'number' ||
    !Number.isFinite(pesoKg) ||
    !Number.isFinite(alturaCm) ||
    pesoKg <= 0 ||
    alturaCm < 50
  ) {
    return null;
  }
  const heightM = alturaCm / 100;
  const bmi = pesoKg / (heightM * heightM);
  return Number.isFinite(bmi) ? Number(bmi.toFixed(1)) : null;
}
