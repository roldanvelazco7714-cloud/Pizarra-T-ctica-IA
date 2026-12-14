import type PptxGenJS from 'pptxgenjs';
import { sanitizeBoardState } from '../engine/polygonValidation';
import {
  BoardState,
  GeminiExerciseResponse,
  PitchMode,
} from '../types/tactical';
import { renderBoardSnapshotToDataUrl } from './exportVideo';
import { preloadAvatarImages } from './imageCompression';

export interface ExportPptxOptions {
  boardState: BoardState;
  playerPhotos?: Readonly<Record<string, string>>;
  lastAiResult?: GeminiExerciseResponse | null;
  title?: string;
}

export interface ExportPptxResult {
  slideCount: number;
  mode: 'static' | 'animation';
}

const PPTX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const PITCH_MODE_LABELS: Record<PitchMode, string> = {
  f11: 'Fútbol 11',
  f11_carriles: 'Fútbol 11 (5 Carriles)',
  f9: 'Fútbol 9',
  f9_carriles: 'Fútbol 9 (5 Carriles)',
  media: 'Media Cancha',
  media_carriles: 'Media Cancha (5 Carriles)',
  area: 'Área Grande',
  liso: 'Campo Liso',
  liso_pasillos_h: 'Campo Liso - Pasillos Horizontales',
  liso_pasillos_v: 'Campo Liso - Pasillos Verticales',
};

function sanitizeHexForPptx(hex: string | undefined, fallback: string): string {
  const cleaned = (hex || '').trim().replace('#', '').toUpperCase();
  return /^[0-9A-F]{6}$/.test(cleaned) ? cleaned : fallback;
}

function buildSafeFilenameSlug(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 44);
}

/**
 * Generates a 16:9 PowerPoint / Google Slides compatible `.pptx` deck using lazy-loaded `pptxgenjs`.
 * - Static mode (or single frame): 1 presentation slide with high-res pitch diagram and tactical parameters.
 * - Animation mode (2+ frames): 1 presentation slide per recorded step (Paso 1, Paso 2, ...).
 * Always revokes temporary ObjectURLs and releases image buffers after download.
 */
export async function exportBoardToPptx(
  options: ExportPptxOptions
): Promise<ExportPptxResult> {
  const { default: PptxGenJSModule } = await import('pptxgenjs');
  const PptxCtor: typeof PptxGenJS = PptxGenJSModule;

  const cleanState = sanitizeBoardState(options.boardState);
  const frames = cleanState.frames;
  if (frames.length === 0) {
    throw new Error('No hay fotogramas disponibles para exportar a PPTX.');
  }

  const isAnimationDeck = cleanState.boardMode !== 'static' && frames.length > 1;
  const deckMode: 'static' | 'animation' = isAnimationDeck ? 'animation' : 'static';
  const pitchLabel = PITCH_MODE_LABELS[cleanState.pitchMode] || 'Cancha Táctica';
  const today = new Date().toISOString().slice(0, 10);
  const deckTitle =
    options.title?.trim() ||
    options.lastAiResult?.titulo?.trim() ||
    `Pizarra Táctica — ${pitchLabel}`;

  const avatarImages = options.playerPhotos
    ? await preloadAvatarImages(options.playerPhotos)
    : undefined;

  const tempDataUrls: string[] = [];
  let objectUrl: string | null = null;

  try {
    const pptx = new PptxCtor();
    pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 inches (16:9)
    pptx.author = 'Pizarra Táctica IA';
    pptx.company = 'Cuerpo Técnico';
    pptx.subject = pitchLabel;
    pptx.title = deckTitle;

    const colorA = sanitizeHexForPptx(cleanState.teamAppearance.colorA, '2563EB');
    const colorB = sanitizeHexForPptx(cleanState.teamAppearance.colorB, 'DC2626');
    const nombreA = cleanState.teamAppearance.nombreA || 'Equipo A';
    const nombreB = cleanState.teamAppearance.nombreB || 'Equipo B';

    const equipmentSummary = Object.entries(
      cleanState.equipment.reduce<Record<string, number>>((acc, item) => {
        acc[item.tipo] = (acc[item.tipo] || 0) + 1;
        return acc;
      }, {})
    )
      .map(([tipo, count]) => `${count} ${tipo}`)
      .join(', ');

    const objectiveText =
      options.lastAiResult?.metodologia?.objetivoPrincipal?.trim() ||
      `Desarrollo técnico-táctico en ${pitchLabel} con estructura de ${nombreA} vs ${nombreB}.`;

    const keyCues = (options.lastAiResult?.metodologia?.consignasClaves || [])
      .slice(0, 4)
      .map((c) => `• ${c}`)
      .join('\n');

    const indicesToExport = isAnimationDeck
      ? frames.map((_, idx) => idx)
      : [Math.min(Math.max(0, cleanState.activeFrameIndex), frames.length - 1)];

    indicesToExport.forEach((frameIdx, slideIdx) => {
      const frame = frames[frameIdx];
      const slide = pptx.addSlide();
      slide.background = { color: '020617' };

      // Top emerald accent bar
      slide.addShape(pptx.ShapeType.rect, {
        x: 0,
        y: 0,
        w: 13.333,
        h: 0.08,
        fill: { color: '10B981' },
        line: { color: '10B981', width: 0 },
      });

      // Header container
      slide.addShape(pptx.ShapeType.rect, {
        x: 0.35,
        y: 0.2,
        w: 12.633,
        h: 0.78,
        fill: { color: '0F172A' },
        line: { color: '1E293B', width: 1 },
      });

      slide.addText(deckTitle, {
        x: 0.55,
        y: 0.24,
        w: 8.8,
        h: 0.38,
        fontSize: 16,
        bold: true,
        color: 'F8FAFC',
        fontFace: 'Arial',
        fit: 'shrink',
        margin: 0,
      });

      slide.addText(`${pitchLabel}  •  ${today}  •  ${nombreA} vs ${nombreB}`, {
        x: 0.55,
        y: 0.62,
        w: 8.8,
        h: 0.26,
        fontSize: 10,
        color: '94A3B8',
        fontFace: 'Arial',
        margin: 0,
      });

      // Step / Mode Pill on top right
      const badgeLabel = isAnimationDeck
        ? `PASO ${frameIdx + 1} DE ${frames.length}`
        : 'PIZARRA ESTÁTICA';
      slide.addShape(pptx.ShapeType.roundRect, {
        x: 9.75,
        y: 0.34,
        w: 3.0,
        h: 0.48,
        fill: { color: isAnimationDeck ? '065F46' : '075985' },
        line: { color: isAnimationDeck ? '34D399' : '38BDF8', width: 1 },
        rectRadius: 0.08,
      });
      slide.addText(badgeLabel, {
        x: 9.75,
        y: 0.34,
        w: 3.0,
        h: 0.48,
        fontSize: 11,
        bold: true,
        color: 'FFFFFF',
        align: 'center',
        valign: 'middle',
        fontFace: 'Arial',
        margin: 0,
      });

      // High-res Pitch Diagram (1000:650 exact ratio -> w: 8.45, h: 5.4925)
      const imgDataUrl = renderBoardSnapshotToDataUrl(
        cleanState,
        frameIdx,
        isAnimationDeck,
        avatarImages
      );
      if (imgDataUrl) {
        tempDataUrls.push(imgDataUrl);
        slide.addShape(pptx.ShapeType.rect, {
          x: 0.35,
          y: 1.14,
          w: 8.53,
          h: 5.57,
          fill: { color: '064E3B' },
          line: { color: '10B981', width: 1.2 },
        });
        slide.addImage({
          data: imgDataUrl,
          x: 0.39,
          y: 1.18,
          w: 8.45,
          h: 5.49,
        });
      }

      // Right Tactical Panel
      slide.addShape(pptx.ShapeType.rect, {
        x: 9.05,
        y: 1.14,
        w: 3.933,
        h: 5.57,
        fill: { color: '0F172A' },
        line: { color: '1E293B', width: 1 },
      });

      slide.addText('PARÁMETROS TÁCTICOS', {
        x: 9.25,
        y: 1.28,
        w: 3.55,
        h: 0.3,
        fontSize: 11,
        bold: true,
        color: '34D399',
        fontFace: 'Arial',
        margin: 0,
      });

      // Team swatches
      slide.addShape(pptx.ShapeType.ellipse, {
        x: 9.25,
        y: 1.66,
        w: 0.18,
        h: 0.18,
        fill: { color: colorA },
        line: { color: 'FFFFFF', width: 0.75 },
      });
      const countA = frame.jugadores.filter((p) => p.equipo === 'A').length;
      slide.addText(`${nombreA}: ${countA} en campo`, {
        x: 9.5,
        y: 1.63,
        w: 3.3,
        h: 0.24,
        fontSize: 10,
        color: 'E2E8F0',
        fontFace: 'Arial',
        margin: 0,
      });

      slide.addShape(pptx.ShapeType.ellipse, {
        x: 9.25,
        y: 1.94,
        w: 0.18,
        h: 0.18,
        fill: { color: colorB },
        line: { color: 'FFFFFF', width: 0.75 },
      });
      const countB = frame.jugadores.filter((p) => p.equipo === 'B').length;
      slide.addText(`${nombreB}: ${countB} en campo`, {
        x: 9.5,
        y: 1.91,
        w: 3.3,
        h: 0.24,
        fontSize: 10,
        color: 'E2E8F0',
        fontFace: 'Arial',
        margin: 0,
      });

      const countC = frame.jugadores.filter((p) => p.equipo === 'C').length;
      const countD = frame.jugadores.filter((p) => p.equipo === 'D').length;
      const countJokers = frame.jugadores.filter((p) => p.equipo === 'neutral').length;
      const extraTeamParts = [
        countC > 0 ? `Equipo C: ${countC}` : '',
        countD > 0 ? `Equipo D: ${countD}` : '',
        countJokers > 0 ? `Comodines: ${countJokers}` : '',
      ].filter(Boolean);
      const passesCount = frame.flechas.filter((a) => a.tipo === 'pase').length;
      const movesCount = frame.flechas.filter((a) => a.tipo === 'movimiento').length;
      const metricsLines = [
        `• Modalidad: ${pitchLabel}`,
        ...(extraTeamParts.length > 0 ? [`• ${extraTeamParts.join('   |   ')}`] : []),
        `• Balones: ${frame.pelotas.length}   |   Zonas: ${frame.zonas.length}`,
        `• Pases: ${passesCount}   |   Movimientos: ${movesCount}`,
        equipmentSummary ? `• Material: ${equipmentSummary}` : '• Material: Sin equipamiento adicional',
      ].join('\n');

      slide.addText(metricsLines, {
        x: 9.25,
        y: 2.26,
        w: 3.55,
        h: 1.15,
        fontSize: 9.5,
        color: 'CBD5E1',
        fontFace: 'Arial',
        valign: 'top',
        margin: 0,
      });

      slide.addText('OBJETIVO DEL EJERCICIO', {
        x: 9.25,
        y: 3.5,
        w: 3.55,
        h: 0.28,
        fontSize: 10.5,
        bold: true,
        color: '38BDF8',
        fontFace: 'Arial',
        margin: 0,
      });

      slide.addText(objectiveText, {
        x: 9.25,
        y: 3.8,
        w: 3.55,
        h: 1.1,
        fontSize: 9.5,
        color: 'E2E8F0',
        fontFace: 'Arial',
        valign: 'top',
        margin: 0,
      });

      const frameNotes = (frame.textos || [])
        .map((t) => `• ${t.text}`)
        .slice(0, 4)
        .join('\n');
      const thirdHeading = frameNotes
        ? 'ANOTACIONES EN CANCHA'
        : keyCues
          ? 'CONSIGNAS CLAVES'
          : 'REFERENCIAS DE LECTURA';
      const thirdBody =
        frameNotes ||
        keyCues ||
        '• Línea continua: Trayecto de pase\n• Línea discontinua: Desmarque / apoyo\n• Zonas sombreadas: Espacios de intervención';

      slide.addText(thirdHeading, {
        x: 9.25,
        y: 4.98,
        w: 3.55,
        h: 0.28,
        fontSize: 10.5,
        bold: true,
        color: 'FBBF24',
        fontFace: 'Arial',
        margin: 0,
      });

      slide.addText(thirdBody, {
        x: 9.25,
        y: 5.28,
        w: 3.55,
        h: 1.3,
        fontSize: 9.5,
        color: 'CBD5E1',
        fontFace: 'Arial',
        valign: 'top',
        margin: 0,
      });

      // Footer
      slide.addText('Pizarra Táctica IA — Presentación compatible con PowerPoint y Google Slides', {
        x: 0.35,
        y: 6.94,
        w: 9.5,
        h: 0.3,
        fontSize: 8.5,
        color: '64748B',
        fontFace: 'Arial',
        margin: 0,
      });

      slide.addText(`Diapositiva ${slideIdx + 1} / ${indicesToExport.length}`, {
        x: 10.35,
        y: 6.94,
        w: 2.633,
        h: 0.3,
        fontSize: 8.5,
        bold: true,
        color: '94A3B8',
        align: 'right',
        fontFace: 'Arial',
        margin: 0,
      });
    });

    const rawOutput = await pptx.write({ outputType: 'arraybuffer' });
    const binaryPart: BlobPart =
      rawOutput instanceof ArrayBuffer
        ? rawOutput
        : rawOutput instanceof Uint8Array
          ? new Uint8Array(rawOutput)
          : rawOutput instanceof Blob
            ? await rawOutput.arrayBuffer()
            : rawOutput;
    const blob = new Blob([binaryPart], { type: PPTX_MIME_TYPE });

    const rawSlug = buildSafeFilenameSlug(deckTitle).replace(/(?:\.pptx|\.zip)+$/gi, '');
    const fileName = `${rawSlug || 'pizarra-tactica'}-${today}.pptx`;

    objectUrl = URL.createObjectURL(blob);
    const urlToRevoke = objectUrl;
    objectUrl = null;

    const link = document.createElement('a');
    link.href = urlToRevoke;
    link.download = fileName;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);

    await new Promise<void>((resolve) => {
      window.setTimeout(() => {
        try {
          link.click();
        } finally {
          if (link.parentNode) {
            link.parentNode.removeChild(link);
          }
          window.setTimeout(() => URL.revokeObjectURL(urlToRevoke), 1000);
          resolve();
        }
      }, 0);
    });

    return {
      slideCount: indicesToExport.length,
      mode: deckMode,
    };
  } finally {
    tempDataUrls.length = 0;
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
