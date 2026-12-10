import React, { useState, useEffect } from 'react';
import { X, FileText, Download } from 'lucide-react';
import { BoardState, GeminiExerciseResponse } from '../../types/tactical';
import {
  PdfVariantItem,
  exportTacticalMethodologyPdf,
  scenarioToBoardState,
} from '../../utils/exportPdf';
import { useAuth } from '../../context/AuthContext';
import { sanitizeMultilineText, sanitizeText } from '../../utils/sanitize';

interface PdfExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  boardState: BoardState;
  lastAiResult: GeminiExerciseResponse | null;
  playerPhotos?: Readonly<Record<string, string>>;
  onExportSuccess: (message: string) => void;
}

const PITCH_NAMES: Record<BoardState['pitchMode'], string> = {
  f11: 'Fútbol 11 Completo',
  f11_carriles: 'Fútbol 11 (5 Carriles)',
  f9: 'Fútbol 9',
  f9_carriles: 'Fútbol 9 (5 Carriles)',
  media: 'Media Cancha',
  media_carriles: 'Media Cancha (5 Carriles)',
  area: 'Área Grande (Pelota Parada)',
  liso: 'Campo Liso (Entrenamiento)',
  liso_pasillos_h: 'Campo Liso - Pasillos Horizontales',
  liso_pasillos_v: 'Campo Liso - Pasillos Verticales',
};

export const PdfExportModal: React.FC<PdfExportModalProps> = ({
  isOpen,
  onClose,
  boardState,
  lastAiResult,
  playerPhotos,
  onExportSuccess,
}) => {
  const { canUseFeature, consumeFeature, openUpgradeModal } = useAuth();
  const [titulo, setTitulo] = useState('Sesión Táctica de Entrenamiento');
  const [categoriaEquipo, setCategoriaEquipo] = useState('');
  const [duracion, setDuracion] = useState('2 bloques de 12 min');
  const [objetivo, setObjetivo] = useState('');
  const [organizacion, setOrganizacion] = useState('');
  const [materialesText, setMaterialesText] = useState('');
  const [reglasText, setReglasText] = useState('');
  const [consignasText, setConsignasText] = useState('');
  const [notasCuerpoTecnico, setNotasCuerpoTecnico] = useState('');
  const [includeAllAiVariants, setIncludeAllAiVariants] = useState(true);
  const [includeCurrentBoard, setIncludeCurrentBoard] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    if (lastAiResult) {
      setTitulo(lastAiResult.titulo || 'Tarea Táctica');
      setDuracion(lastAiResult.metodologia.duracionSugerida || '');
      setObjetivo(lastAiResult.metodologia.objetivoPrincipal || '');
      setOrganizacion(lastAiResult.metodologia.organizacion || '');
      setMaterialesText((lastAiResult.metodologia.materiales || []).join('\n'));
      setReglasText((lastAiResult.metodologia.reglasDeProvocacion || []).join('\n'));
      setConsignasText((lastAiResult.metodologia.consignasClaves || []).join('\n'));
      setIncludeAllAiVariants(true);
      setIncludeCurrentBoard(false);
    } else {
      const equipSummary = boardState.equipment.reduce<Record<string, number>>((acc, e) => {
        acc[e.tipo] = (acc[e.tipo] || 0) + 1;
        return acc;
      }, {});
      const autoMaterials = Object.entries(equipSummary).map(
        ([tipo, count]) => `${count} ${tipo}(s)`
      );
      const ballCount = boardState.frames[0]?.pelotas.length || 0;
      if (ballCount > 0) autoMaterials.push(`${ballCount} balón(es)`);

      setTitulo(`Pizarra Táctica — ${PITCH_NAMES[boardState.pitchMode]}`);
      setDuracion('2 bloques de 10 minutos');
      setObjetivo(
        'Desarrollo de automatismos tácticos y toma de decisiones según estructura en pizarra.'
      );
      setOrganizacion(
        `Espacio: ${PITCH_NAMES[boardState.pitchMode]}. Secuencia de ${boardState.frames.length} fotograma(s) con ${boardState.frames[0]?.jugadores.length || 0} jugador(es) en campo.`
      );
      setMaterialesText(autoMaterials.join('\n') || 'Conos, platos y balones');
      setReglasText(
        'Máximo 2-3 toques en zona de iniciación.\nTransición rápida tras pérdida o recuperación.'
      );
      setConsignasText(
        'Perfilación corporal orientada antes de recibir.\nComunicación constante y ocupación racional de carriles.'
      );
      setIncludeAllAiVariants(false);
      setIncludeCurrentBoard(true);
    }
  }, [isOpen, lastAiResult, boardState]);

  if (!isOpen) return null;

  const parseLines = (raw: string) =>
    raw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

  const buildSelectedVariants = (): PdfVariantItem[] => {
    const list: PdfVariantItem[] = [];
    if (lastAiResult && includeAllAiVariants && lastAiResult.escenarios.length > 0) {
      lastAiResult.escenarios.forEach((esc) => {
        list.push({
          nombre: esc.nombre,
          descripcion: esc.descripcion,
          boardState: scenarioToBoardState(
            esc,
            boardState.teamAppearance,
            Boolean(boardState.isPitchFlipped),
            Boolean(boardState.showPlayerNames)
          ),
        });
      });
    }
    if (includeCurrentBoard || list.length === 0) {
      list.push({
        nombre:
          list.length > 0
            ? 'Pizarra Actual (Edición del Cuerpo Técnico)'
            : 'Diagrama Táctico en Pizarra',
        descripcion: `Secuencia completa (${boardState.frames.length} ${boardState.frames.length === 1 ? 'fotograma' : 'fotogramas'}).`,
        boardState,
      });
    }
    return list;
  };

  const previewVariants = buildSelectedVariants();
  const totalDiagrams = previewVariants.reduce(
    (acc, v) => acc + v.boardState.frames.length,
    0
  );

  const handleDownload = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!canUseFeature('pdf')) {
      openUpgradeModal('pdf');
      return;
    }
    try {
      await exportTacticalMethodologyPdf({
        titulo: sanitizeText(titulo, 120) || 'Ficha Metodológica',
        categoriaEquipo: sanitizeText(categoriaEquipo, 60) || undefined,
        modalidadLabel: PITCH_NAMES[boardState.pitchMode],
        notasCuerpoTecnico: sanitizeMultilineText(notasCuerpoTecnico, 1000) || undefined,
        teamAppearance: boardState.teamAppearance,
        playerPhotos,
        metodologia: {
          objetivoPrincipal: sanitizeMultilineText(objetivo, 800),
          organizacion: sanitizeMultilineText(organizacion, 800),
          materiales: parseLines(materialesText)
            .map((line) => sanitizeText(line, 120))
            .filter(Boolean),
          reglasDeProvocacion: parseLines(reglasText)
            .map((line) => sanitizeText(line, 240))
            .filter(Boolean),
          consignasClaves: parseLines(consignasText)
            .map((line) => sanitizeText(line, 240))
            .filter(Boolean),
          duracionSugerida: sanitizeText(duracion, 80),
        },
        variantes: previewVariants,
      });

      await consumeFeature('pdf');
      onExportSuccess('Ficha metodológica PDF descargada');
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo generar el documento PDF.'
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-3">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-[95vw] max-w-2xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-base font-bold text-white">Exportar Ficha Metodológica PDF</h2>
              <p className="text-xs text-slate-400">
                Compila ficha metodológica completa y diagramas limpios de cada variante para el cuerpo técnico
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar exportación PDF"
            className="min-w-[36px] min-h-[36px] p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center touch-manipulation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleDownload} className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Título del Ejercicio / Sesión
              </label>
              <input
                type="text"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                required
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Categoría / Equipo
              </label>
              <input
                type="text"
                value={categoriaEquipo}
                onChange={(e) => setCategoriaEquipo(e.target.value)}
                placeholder="Ej: Primera / Sub-19"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Duración Sugerida
              </label>
              <input
                type="text"
                value={duracion}
                onChange={(e) => setDuracion(e.target.value)}
                placeholder="Ej: 2x10 min"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1">
              Objetivo Principal
            </label>
            <textarea
              rows={2}
              value={objetivo}
              onChange={(e) => setObjetivo(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white resize-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1">
              Organización y Espacio
            </label>
            <textarea
              rows={2}
              value={organizacion}
              onChange={(e) => setOrganizacion(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Materiales (uno por línea)
              </label>
              <textarea
                rows={4}
                value={materialesText}
                onChange={(e) => setMaterialesText(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2 text-xs text-white resize-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-amber-300 mb-1">
                Reglas de Provocación
              </label>
              <textarea
                rows={4}
                value={reglasText}
                onChange={(e) => setReglasText(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2 text-xs text-white resize-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-sky-300 mb-1">
                Consignas Claves
              </label>
              <textarea
                rows={4}
                value={consignasText}
                onChange={(e) => setConsignasText(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2 text-xs text-white resize-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-teal-300 mb-1">
              Observaciones / Notas del Cuerpo Técnico (opcional)
            </label>
            <textarea
              rows={2}
              value={notasCuerpoTecnico}
              onChange={(e) => setNotasCuerpoTecnico(e.target.value)}
              placeholder="Ej: Ajustar amplitud según bloque defensivo rival, rotación de comodines cada 3 min..."
              className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2 text-xs text-white resize-none"
            />
          </div>

          {lastAiResult && lastAiResult.escenarios.length > 0 && (
            <div className="space-y-2 p-2.5 rounded-xl bg-slate-950 border border-emerald-500/40 text-xs text-slate-200">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeAllAiVariants}
                  onChange={(e) => setIncludeAllAiVariants(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>
                  Incluir todas las variantes del último ejercicio IA ({lastAiResult.escenarios.length} escenarios)
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeCurrentBoard}
                  onChange={(e) => setIncludeCurrentBoard(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>
                  Anexar también el diagrama actual de la pizarra ({boardState.frames.length} paso{boardState.frames.length === 1 ? '' : 's'})
                </span>
              </label>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-red-950/60 border border-red-700/70 text-red-200 text-xs">
              {errorMsg}
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800">
            <span className="text-[11px] text-slate-400">
              Documento A4: <strong className="text-emerald-300">{previewVariants.length}</strong> variante(s) •{' '}
              <strong className="text-emerald-300">{totalDiagrams}</strong> diagrama(s) limpio(s)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg touch-manipulation"
              >
                <Download className="w-4 h-4" />
                Descargar Ficha PDF
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
