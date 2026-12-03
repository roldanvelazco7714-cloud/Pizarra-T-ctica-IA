import { jsPDF } from 'jspdf';
import { DEFAULT_TEAM_APPEARANCE } from '../data/defaultData';
import {
  AnimationFrame,
  BoardState,
  EquipmentType,
  GeminiExerciseResponse,
  GeminiMethodology,
  GeminiScenario,
  PitchMode,
  SavedExercise,
  TeamAppearance,
} from '../types/tactical';
import { clampNormX, clampNormY } from './coordinates';
import { sanitizeBoardState } from '../engine/polygonValidation';
import { renderBoardSnapshotToDataUrl } from './exportVideo';

export interface PdfVariantItem {
  nombre: string;
  descripcion?: string;
  boardState: BoardState;
}

export interface PdfMethodologyDossier {
  titulo: string;
  fecha?: string;
  categoriaEquipo?: string;
  modalidadLabel?: string;
  notasCuerpoTecnico?: string;
  teamAppearance?: TeamAppearance;
  metodologia: GeminiMethodology;
  variantes: PdfVariantItem[];
}

const PITCH_NAMES: Record<PitchMode, string> = {
  f11: 'Fútbol 11 Completo',
  f9: 'Fútbol 9',
  media: 'Media Cancha',
  area: 'Área Grande (Pelota Parada)',
  liso: 'Campo Liso (Entrenamiento)',
};

/**
 * Normalizes text for jsPDF standard WinAnsi/Helvetica encoding so Spanish accents
 * render cleanly while unsupported emojis or Unicode arrows never produce garbled glyphs.
 */
function sanitizePdfText(raw: string): string {
  return (raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/[→➜➔]/g, '->')
    .replace(/[←]/g, '<-')
    .replace(/[↔]/g, '<->')
    .replace(/[≥]/g, '>=')
    .replace(/[≤]/g, '<=')
    .replace(/[≈]/g, '~')
    .replace(/[✓✔]/g, '[OK]')
    .replace(/[✕✖✗]/g, '[X]')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    // Strip surrogate pairs (emojis) and glyphs outside WinAnsi printable range
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')
    .replace(/[^\u0009\u000A\u0020-\u00FF•–—€]/g, '')
    .trim();
}

function hexToRgb(hex: string, fallback: [number, number, number]): [number, number, number] {
  const clean = (hex || '').trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function scenarioToBoardState(
  scenario: GeminiScenario,
  teamAppearance: TeamAppearance = DEFAULT_TEAM_APPEARANCE
): BoardState {
  const equipment = (scenario.materialesEnCancha || [])
    .filter((m) => m.tipo !== 'pelota')
    .map((m, idx) => ({
      id: `pdf-eq-${idx}`,
      tipo: m.tipo as Exclude<EquipmentType, 'pelota'>,
      x: clampNormX(m.x),
      y: clampNormY(m.y),
      color: m.color || '#f97316',
      rotation: 0,
    }));

  const frames: AnimationFrame[] = (scenario.fotogramas || []).map((fg, fIdx) => ({
    id: `pdf-frame-${fIdx}`,
    paso: fg.paso || fIdx + 1,
    jugadores: (fg.jugadores || []).map((j, jIdx) => ({
      id: j.id || `${j.equipo}${j.dorsal}-${jIdx}`,
      dorsal: j.dorsal || jIdx + 1,
      nombre: j.nombre || `J${j.dorsal}`,
      equipo: j.equipo === 'B' ? 'B' : 'A',
      x: clampNormX(j.x),
      y: clampNormY(j.y),
    })),
    pelotas:
      Array.isArray(fg.pelotas) && fg.pelotas.length > 0
        ? fg.pelotas.map((b, bIdx) => ({
            id: `pdf-ball-${bIdx}`,
            x: clampNormX(b.x),
            y: clampNormY(b.y),
          }))
        : [],
    flechas: (fg.flechas || []).map((a, aIdx) => ({
      id: `pdf-arr-${fIdx}-${aIdx}`,
      tipo: a.tipo === 'movimiento' ? 'movimiento' : 'pase',
      x1: clampNormX(a.x1),
      y1: clampNormY(a.y1),
      x2: clampNormX(a.x2),
      y2: clampNormY(a.y2),
      color: a.color || (a.tipo === 'movimiento' ? '#facc15' : '#ffffff'),
    })),
    zonas: [],
    textos: (fg.textos || [])
      .filter((t) => typeof t?.text === 'string' && t.text.trim().length > 0)
      .map((t, tIdx) => ({
        id: `pdf-txt-${fIdx}-${tIdx}`,
        text: t.text.trim().slice(0, 80),
        x: clampNormX(t.x),
        y: clampNormY(t.y),
        color: t.color || '#ffffff',
        fontSize: t.fontSize || 14,
      })),
  }));

  return {
    pitchMode: scenario.tipoCancha || 'f11',
    equipment,
    teamAppearance,
    activeFrameIndex: 0,
    frames:
      frames.length > 0
        ? frames
        : [
            {
              id: 'pdf-empty',
              paso: 1,
              jugadores: [],
              pelotas: [],
              flechas: [],
              zonas: [],
              textos: [],
            },
          ],
  };
}

export function exportTacticalMethodologyPdf(dossier: PdfMethodologyDossier): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = doc.internal.pageSize.getWidth(); // 210
  const pageH = doc.internal.pageSize.getHeight(); // 297
  const margin = 14;
  const contentW = pageW - margin * 2; // 182
  const topStartY = 18;
  const bottomLimit = pageH - 16;

  const teamAppearance =
    dossier.teamAppearance ||
    dossier.variantes[0]?.boardState.teamAppearance ||
    DEFAULT_TEAM_APPEARANCE;

  const cleanTitle = sanitizePdfText(dossier.titulo) || 'Tarea Táctica de Entrenamiento';
  let y = 14;

  const addNewPage = () => {
    doc.addPage();
    y = topStartY;
  };

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      addNewPage();
    }
  };

  // --- HEADER BANNER (dynamic height to prevent overlap) ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  const titleLines = doc.splitTextToSize(cleanTitle, contentW - 14).slice(0, 3);

  const metaParts = [
    dossier.categoriaEquipo ? `Plantel: ${sanitizePdfText(dossier.categoriaEquipo)}` : '',
    dossier.modalidadLabel ? `Modalidad: ${sanitizePdfText(dossier.modalidadLabel)}` : '',
    dossier.metodologia.duracionSugerida
      ? `Duración: ${sanitizePdfText(dossier.metodologia.duracionSugerida)}`
      : '',
    `Fecha: ${sanitizePdfText(dossier.fecha || new Date().toISOString().slice(0, 10))}`,
  ].filter(Boolean);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  const metaLines = doc.splitTextToSize(metaParts.join('   |   '), contentW - 14).slice(0, 2);

  const bannerHeight = 12 + titleLines.length * 5.8 + 2.5 + metaLines.length * 4 + 3.5;

  doc.setFillColor(15, 23, 42); // slate-900
  doc.roundedRect(margin, y, contentW, bannerHeight, 3, 3, 'F');
  doc.setFillColor(16, 185, 129); // emerald-500 accent bar
  doc.rect(margin, y, 3.2, bannerHeight, 'F');

  doc.setTextColor(52, 211, 153);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text('PIZARRA TÁCTICA IA  •  FICHA METODOLÓGICA DEL CUERPO TÉCNICO', margin + 7, y + 6.2);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  let headerCursorY = y + 12.8;
  titleLines.forEach((line: string) => {
    doc.text(line, margin + 7, headerCursorY);
    headerCursorY += 5.8;
  });

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  headerCursorY += 1.2;
  metaLines.forEach((line: string) => {
    doc.text(line, margin + 7, headerCursorY);
    headerCursorY += 4;
  });

  y += bannerHeight + 5;

  // --- TACTICAL SYMBOLOGY LEGEND STRIP ---
  const renderLegendStrip = () => {
    const legendH = 10.5;
    ensureSpace(legendH + 4);
    doc.setFillColor(241, 245, 249); // slate-100
    doc.setDrawColor(203, 213, 225); // slate-300
    doc.roundedRect(margin, y, contentW, legendH, 2, 2, 'FD');

    const cy = y + legendH / 2;
    let cx = margin + 5;

    const rgbA = hexToRgb(teamAppearance.colorA, [37, 99, 235]);
    const rgbB = hexToRgb(teamAppearance.colorB, [220, 38, 38]);

    // Team A swatch
    doc.setFillColor(rgbA[0], rgbA[1], rgbA[2]);
    doc.setDrawColor(255, 255, 255);
    doc.circle(cx, cy, 2.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(30, 41, 59);
    const labelA = sanitizePdfText(teamAppearance.nombreA || 'Equipo A').slice(0, 16);
    doc.text(labelA, cx + 4, cy + 0.9);
    cx += 9 + doc.getTextWidth(labelA);

    // Team B swatch
    doc.setFillColor(rgbB[0], rgbB[1], rgbB[2]);
    doc.circle(cx, cy, 2.2, 'FD');
    const labelB = sanitizePdfText(teamAppearance.nombreB || 'Equipo B').slice(0, 16);
    doc.text(labelB, cx + 4, cy + 0.9);
    cx += 11 + doc.getTextWidth(labelB);

    // Solid pass line
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.7);
    doc.line(cx, cy, cx + 8, cy);
    doc.setFillColor(15, 23, 42);
    doc.triangle(cx + 9.5, cy, cx + 7.2, cy - 1.2, cx + 7.2, cy + 1.2, 'F');
    doc.setFont('helvetica', 'normal');
    doc.text('Pase', cx + 11.5, cy + 0.9);
    cx += 23;

    // Dashed movement line
    doc.setDrawColor(202, 138, 4); // amber-600 for white paper contrast
    doc.setLineWidth(0.7);
    doc.line(cx, cy, cx + 3, cy);
    doc.line(cx + 4.5, cy, cx + 7.5, cy);
    doc.setFillColor(202, 138, 4);
    doc.triangle(cx + 9.5, cy, cx + 7.2, cy - 1.2, cx + 7.2, cy + 1.2, 'F');
    doc.setTextColor(30, 41, 59);
    doc.text('Desmarque / Mov.', cx + 11.5, cy + 0.9);
    cx += 39;

    // Zone box
    doc.setFillColor(16, 185, 129);
    doc.setDrawColor(16, 185, 129);
    doc.rect(cx, cy - 1.8, 4.5, 3.6, 'S');
    doc.text('Zona Táctica', cx + 6.5, cy + 0.9);

    doc.setLineWidth(0.2);
    y += legendH + 4.5;
  };

  renderLegendStrip();

  // --- PAGINATED SECTION CARD RENDERER ---
  const renderSectionCard = (
    heading: string,
    accentRgb: [number, number, number],
    bodyItems: string[],
    numbered = false
  ) => {
    const cleanItems = bodyItems.map((s) => sanitizePdfText(s)).filter(Boolean);
    if (cleanItems.length === 0) return;

    const lineHeight = 4.4;
    const itemGap = 1.4;
    const cardHeaderHeight = 10.5;
    const cardBottomPad = 2.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);

    const formattedBlocks: string[][] = cleanItems.map((item, idx) => {
      const prefix =
        cleanItems.length === 1 && !numbered ? '' : numbered ? `${idx + 1}. ` : '• ';
      return doc.splitTextToSize(`${prefix}${item}`, contentW - 12);
    });

    // Flatten into atomic visual rows so even very long paragraphs paginate cleanly
    const rows: Array<{ text: string; extraGapAfter: number }> = [];
    formattedBlocks.forEach((lines, blockIdx) => {
      lines.forEach((line, lineIdx) => {
        const isLastLineOfBlock = lineIdx === lines.length - 1;
        const isLastBlock = blockIdx === formattedBlocks.length - 1;
        rows.push({
          text: line,
          extraGapAfter: isLastLineOfBlock && !isLastBlock ? itemGap : 0,
        });
      });
    });

    let rowIndex = 0;
    let isContinuation = false;

    while (rowIndex < rows.length) {
      const minNeeded = cardHeaderHeight + lineHeight + cardBottomPad + 2;
      if (y + minNeeded > bottomLimit) {
        addNewPage();
      }

      const availableForRows = bottomLimit - y - cardHeaderHeight - cardBottomPad;
      const chunkRows: typeof rows = [];
      let usedRowsHeight = 0;

      while (rowIndex < rows.length) {
        const r = rows[rowIndex];
        const rowCost = lineHeight + r.extraGapAfter;
        if (chunkRows.length > 0 && usedRowsHeight + rowCost > availableForRows) {
          break;
        }
        chunkRows.push(r);
        usedRowsHeight += rowCost;
        rowIndex++;
      }

      const boxHeight = cardHeaderHeight + usedRowsHeight + cardBottomPad;

      doc.setFillColor(248, 250, 252); // slate-50
      doc.setDrawColor(226, 232, 240); // slate-200
      doc.roundedRect(margin, y, contentW, boxHeight, 2.2, 2.2, 'FD');

      doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
      doc.rect(margin, y, 2.5, boxHeight, 'F');

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.2);
      const headerTitle = isContinuation
        ? `${sanitizePdfText(heading).toUpperCase()} (CONT.)`
        : sanitizePdfText(heading).toUpperCase();
      doc.text(headerTitle, margin + 6, y + 6.2);

      doc.setTextColor(51, 65, 85);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.2);

      let cursorY = y + 11.2;
      chunkRows.forEach((r) => {
        doc.text(r.text, margin + 6, cursorY);
        cursorY += lineHeight + r.extraGapAfter;
      });

      y += boxHeight + 4;
      isContinuation = true;

      if (rowIndex < rows.length) {
        addNewPage();
      }
    }
  };

  // --- METHODOLOGY SECTIONS ---
  renderSectionCard(
    'Objetivo Principal',
    [14, 165, 233], // sky-500
    [dossier.metodologia.objetivoPrincipal || 'No especificado.']
  );

  renderSectionCard(
    'Organización y Espacio',
    [16, 185, 129], // emerald-500
    [dossier.metodologia.organizacion || 'No especificado.']
  );

  if (dossier.metodologia.materiales.length > 0) {
    renderSectionCard(
      'Materiales Necesarios',
      [249, 115, 22], // orange-500
      dossier.metodologia.materiales
    );
  }

  if (dossier.metodologia.reglasDeProvocacion.length > 0) {
    renderSectionCard(
      'Reglas de Provocación',
      [245, 158, 11], // amber-500
      dossier.metodologia.reglasDeProvocacion,
      true
    );
  }

  if (dossier.metodologia.consignasClaves.length > 0) {
    renderSectionCard(
      'Consignas Claves del Cuerpo Técnico',
      [99, 102, 241], // indigo-500
      dossier.metodologia.consignasClaves
    );
  }

  if (dossier.notasCuerpoTecnico && dossier.notasCuerpoTecnico.trim()) {
    renderSectionCard(
      'Observaciones y Correcciones en Campo',
      [20, 184, 166], // teal-500
      dossier.notasCuerpoTecnico.split('\n')
    );
  }

  // --- TACTICAL DIAGRAMS & VARIANTS ---
  if (dossier.variantes.length > 0) {
    ensureSpace(26);
    y += 2;
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y, margin + contentW, y);
    y += 6;

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(
      `DIAGRAMAS TÁCTICOS Y VARIANTES (${dossier.variantes.length})`,
      margin,
      y
    );
    y += 6;

    for (const variante of dossier.variantes) {
      const frames = variante.boardState.frames;
      const pitchName = PITCH_NAMES[variante.boardState.pitchMode] || variante.boardState.pitchMode;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      const cleanDesc = variante.descripcion ? sanitizePdfText(variante.descripcion) : '';
      const descLines = cleanDesc ? doc.splitTextToSize(cleanDesc, contentW - 4) : [];
      const headerHeight = 8 + descLines.length * 4.2;

      const singleDiagramH = contentW * (650 / 1000);
      const gridCardH = ((contentW - 6) / 2) * (650 / 1000);
      ensureSpace(headerHeight + (frames.length <= 1 ? singleDiagramH + 10 : gridCardH + 14));

      // Variant Title & Modality Badge
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      const badgeText = `${pitchName} • ${frames.length} ${frames.length === 1 ? 'paso' : 'pasos'}`;
      doc.setFontSize(8);
      const badgeW = doc.getTextWidth(badgeText) + 6;
      doc.setFontSize(10.5);
      const varTitleLines = doc.splitTextToSize(
        sanitizePdfText(variante.nombre) || 'Variante Táctica',
        contentW - badgeW - 6
      );
      doc.text(varTitleLines[0], margin, y);

      doc.setFillColor(226, 232, 240);
      doc.setFontSize(8);
      doc.roundedRect(margin + contentW - badgeW, y - 4, badgeW, 5.5, 1.5, 1.5, 'F');
      doc.setTextColor(51, 65, 85);
      doc.text(badgeText, margin + contentW - badgeW + 3, y - 0.3);

      y += 5;

      if (descLines.length > 0) {
        doc.setTextColor(71, 85, 105);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        descLines.forEach((line: string) => {
          ensureSpace(5);
          doc.text(line, margin, y);
          y += 4.2;
        });
        y += 2;
      }

      if (frames.length === 1) {
        const imgW = contentW;
        const imgH = imgW * (650 / 1000); // exact 1000:650 aspect ratio (~118.3mm)
        ensureSpace(imgH + 11);
        const dataUrl = renderBoardSnapshotToDataUrl(variante.boardState, 0, false);
        if (dataUrl) {
          doc.setDrawColor(148, 163, 184);
          doc.roundedRect(margin - 0.4, y - 0.4, imgW + 0.8, imgH + 0.8, 1.5, 1.5, 'S');
          doc.addImage(dataUrl, 'JPEG', margin, y, imgW, imgH, undefined, 'FAST');
        }
        const f0 = frames[0];
        const countA = f0.jugadores.filter((p) => p.equipo === 'A').length;
        const countB = f0.jugadores.filter((p) => p.equipo === 'B').length;
        const passes = f0.flechas.filter((a) => a.tipo === 'pase').length;
        const moves = f0.flechas.filter((a) => a.tipo === 'movimiento').length;
        doc.setTextColor(100, 116, 139);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.text(
          `${sanitizePdfText(teamAppearance.nombreA)}: ${countA} jug.  |  ${sanitizePdfText(teamAppearance.nombreB)}: ${countB} jug.  |  Pases: ${passes}  |  Desmarques: ${moves}`,
          margin + imgW / 2,
          y + imgH + 4.2,
          { align: 'center' }
        );
        y += imgH + 10;
      } else {
        // 2-column clean diagram grid for multi-step progression
        const colGap = 6;
        const cardW = (contentW - colGap) / 2; // 88mm
        const cardH = cardW * (650 / 1000); // 57.2mm

        for (let i = 0; i < frames.length; i += 2) {
          ensureSpace(cardH + 13);

          for (let col = 0; col < 2; col++) {
            const idx = i + col;
            if (idx >= frames.length) break;
            const xPos = margin + col * (cardW + colGap);
            const dataUrl = renderBoardSnapshotToDataUrl(variante.boardState, idx, true);
            if (dataUrl) {
              doc.setDrawColor(148, 163, 184);
              doc.roundedRect(xPos - 0.3, y - 0.3, cardW + 0.6, cardH + 0.6, 1.5, 1.5, 'S');
              doc.addImage(dataUrl, 'JPEG', xPos, y, cardW, cardH, undefined, 'FAST');
            }
            const f = frames[idx];
            const passes = f.flechas.filter((a) => a.tipo === 'pase').length;
            const moves = f.flechas.filter((a) => a.tipo === 'movimiento').length;
            doc.setTextColor(51, 65, 85);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.2);
            doc.text(`Secuencia — Paso ${idx + 1}`, xPos + cardW / 2, y + cardH + 4.1, {
              align: 'center',
            });
            doc.setTextColor(100, 116, 139);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.3);
            doc.text(
              `${f.jugadores.length} jug. • ${passes} pase(s) • ${moves} mov.`,
              xPos + cardW / 2,
              y + cardH + 7.6,
              { align: 'center' }
            );
          }

          y += cardH + 12.5;
        }
      }
    }
  }

  // --- RUNNING HEADERS (Pages 2+) & PAGE FOOTERS (All Pages) ---
  const totalPages = doc.getNumberOfPages();
  const shortHeaderTitle =
    cleanTitle.length > 58 ? `${cleanTitle.slice(0, 55)}...` : cleanTitle;

  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);

    if (p > 1) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(16, 185, 129);
      doc.text('PIZARRA TÁCTICA IA', margin, 9.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(100, 116, 139);
      doc.text(shortHeaderTitle, margin + contentW, 9.5, { align: 'right' });
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, 11.5, margin + contentW, 11.5);
    }

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageH - 11, margin + contentW, pageH - 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Pizarra Táctica IA — Ficha Metodológica del Cuerpo Técnico',
      margin,
      pageH - 6.5
    );
    doc.text(`Página ${p} de ${totalPages}`, margin + contentW, pageH - 6.5, {
      align: 'right',
    });
  }

  const safeSlug = cleanTitle
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);

  doc.save(`${safeSlug || 'ficha-metodologica'}-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportGeminiResponseToPdf(
  response: GeminiExerciseResponse,
  teamAppearance: TeamAppearance = DEFAULT_TEAM_APPEARANCE
): void {
  const firstPitch = response.escenarios[0]?.tipoCancha || 'f11';
  exportTacticalMethodologyPdf({
    titulo: response.titulo,
    modalidadLabel: PITCH_NAMES[firstPitch],
    teamAppearance,
    metodologia: response.metodologia,
    variantes: response.escenarios.map((esc) => ({
      nombre: esc.nombre,
      descripcion: esc.descripcion,
      boardState: scenarioToBoardState(esc, teamAppearance),
    })),
  });
}

export function exportSavedExerciseToPdf(
  exercise: SavedExercise,
  teamAppearance: TeamAppearance = DEFAULT_TEAM_APPEARANCE
): void {
  const variantes: PdfVariantItem[] = [];
  if (exercise.boardSnapshot) {
    variantes.push({
      nombre: 'Diagrama Táctico',
      boardState: sanitizeBoardState({
        ...exercise.boardSnapshot,
        teamAppearance: exercise.boardSnapshot.teamAppearance || teamAppearance,
      }),
    });
  } else if (exercise.escenario) {
    variantes.push({
      nombre: exercise.escenario.nombre,
      descripcion: exercise.escenario.descripcion,
      boardState: scenarioToBoardState(exercise.escenario, teamAppearance),
    });
  }

  exportTacticalMethodologyPdf({
    titulo: exercise.titulo,
    fecha: exercise.fechaCreacion,
    modalidadLabel: PITCH_NAMES[exercise.modalidad],
    teamAppearance,
    metodologia: exercise.metodologia || {
      objetivoPrincipal: 'Trabajo técnico-táctico en pizarra.',
      organizacion: 'Según distribución gráfica en diagrama.',
      materiales: [],
      reglasDeProvocacion: [],
      consignasClaves: [],
      duracionSugerida: '',
    },
    variantes,
  });
}
