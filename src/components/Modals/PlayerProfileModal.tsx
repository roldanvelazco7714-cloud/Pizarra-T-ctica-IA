import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Camera,
  Check,
  FileText,
  Plus,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  PhysicalLoadRecord,
  PhysicalStatus,
  PreferredFoot,
  SquadPlayer,
  TeamAppearance,
} from '../../types/tactical';
import {
  compressPlayerPhotoFile,
  computeBmi,
} from '../../utils/imageCompression';
import { useAuth } from '../../context/AuthContext';
import { sanitizeMultilineText, sanitizeText } from '../../utils/sanitize';

interface PlayerProfileModalProps {
  isOpen: boolean;
  player: SquadPlayer | null;
  teamAppearance: TeamAppearance;
  onClose: () => void;
  onSave: (updatedPlayer: SquadPlayer) => boolean | void;
}

type ProfileTab = 'perfil' | 'pf';

const PREFERRED_FEET: PreferredFoot[] = ['Derecho', 'Izquierdo', 'Ambidiestro'];
const PHYSICAL_STATUSES: PhysicalStatus[] = ['Apto', 'Diferenciado', 'Lesionado'];

function calculateAgeFromDob(dob: string): number | undefined {
  if (!dob) return undefined;
  const parsed = new Date(`${dob}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return undefined;
  const now = new Date();
  let age = now.getFullYear() - parsed.getFullYear();
  const m = now.getMonth() - parsed.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < parsed.getDate())) {
    age -= 1;
  }
  return age >= 4 && age <= 80 ? age : undefined;
}

export const PlayerProfileModal: React.FC<PlayerProfileModalProps> = ({
  isOpen,
  player,
  teamAppearance,
  onClose,
  onSave,
}) => {
  const { canUseFeature, consumeFeature, openUpgradeModal } = useAuth();
  const [activeTab, setActiveTab] = useState<ProfileTab>('perfil');

  // Profile tab state
  const [nombre, setNombre] = useState('');
  const [apellido, setApellido] = useState('');
  const [fechaNacimiento, setFechaNacimiento] = useState('');
  const [edad, setEdad] = useState('');
  const [categoria, setCategoria] = useState('');
  const [dorsal, setDorsal] = useState('1');
  const [posicion, setPosicion] = useState('MC');
  const [pieHabil, setPieHabil] = useState<PreferredFoot>('Derecho');
  const [observacionesTecnicas, setObservacionesTecnicas] = useState('');
  const [fotoDataUrl, setFotoDataUrl] = useState<string | undefined>(undefined);
  const [photoInfo, setPhotoInfo] = useState<string | null>(null);

  // PF tab state
  const [pesoKg, setPesoKg] = useState('');
  const [alturaCm, setAlturaCm] = useState('');
  const [estadoFisico, setEstadoFisico] = useState<PhysicalStatus>('Apto');
  const [historialCargas, setHistorialCargas] = useState<PhysicalLoadRecord[]>([]);

  // New load entry form
  const [loadFecha, setLoadFecha] = useState(() => new Date().toISOString().slice(0, 10));
  const [loadRpe, setLoadRpe] = useState('6');
  const [loadMinutos, setLoadMinutos] = useState('60');
  const [loadNotas, setLoadNotas] = useState('');

  const [isCompressing, setIsCompressing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen || !player) return;
    setActiveTab('perfil');
    setErrorMsg(null);
    setPhotoInfo(null);
    setNombre(player.nombre || '');
    setApellido(player.apellido || '');
    setFechaNacimiento(player.fechaNacimiento || '');
    setEdad(player.edad !== undefined ? String(player.edad) : '');
    setCategoria(player.categoria || '');
    setDorsal(String(player.dorsal));
    setPosicion(player.posicion || 'MC');
    setPieHabil(player.pieHabil || 'Derecho');
    setObservacionesTecnicas(player.observacionesTecnicas || '');
    setFotoDataUrl(player.fotoDataUrl);

    const pf = player.perfilFisico;
    setPesoKg(pf?.pesoKg !== undefined ? String(pf.pesoKg) : '');
    setAlturaCm(pf?.alturaCm !== undefined ? String(pf.alturaCm) : '');
    setEstadoFisico(pf?.estadoFisico || 'Apto');
    setHistorialCargas(Array.isArray(pf?.historialCargas) ? pf.historialCargas : []);

    setLoadFecha(new Date().toISOString().slice(0, 10));
    setLoadRpe('6');
    setLoadMinutos('60');
    setLoadNotas('');
  }, [isOpen, player]);

  if (!isOpen || !player) return null;

  const teamColor =
    player.equipo === 'A' ? teamAppearance.colorA : teamAppearance.colorB;
  const teamText =
    player.equipo === 'A' ? teamAppearance.colorTextoA : teamAppearance.colorTextoB;
  const teamName =
    player.equipo === 'A' ? teamAppearance.nombreA : teamAppearance.nombreB;

  const parsedPeso = pesoKg.trim() ? parseFloat(pesoKg) : undefined;
  const parsedAltura = alturaCm.trim() ? parseFloat(alturaCm) : undefined;
  const liveBmi = computeBmi(
    parsedPeso && Number.isFinite(parsedPeso) ? parsedPeso : undefined,
    parsedAltura && Number.isFinite(parsedAltura) ? parsedAltura : undefined
  );

  const buildDraftPlayer = (): SquadPlayer => {
    const parsedDorsal = parseInt(dorsal, 10);
    const parsedEdad = edad.trim() ? parseInt(edad, 10) : undefined;
    const validPeso =
      parsedPeso !== undefined && Number.isFinite(parsedPeso) && parsedPeso > 0
        ? Number(parsedPeso.toFixed(1))
        : undefined;
    const validAltura =
      parsedAltura !== undefined && Number.isFinite(parsedAltura) && parsedAltura >= 50
        ? Math.round(parsedAltura)
        : undefined;

    return {
      ...player,
      dorsal: Number.isNaN(parsedDorsal) ? player.dorsal : Math.max(0, Math.min(99, parsedDorsal)),
      nombre: sanitizeText(nombre, 24) || player.nombre,
      apellido: sanitizeText(apellido, 40) || undefined,
      fechaNacimiento: sanitizeText(fechaNacimiento, 20) || undefined,
      edad:
        parsedEdad !== undefined && !Number.isNaN(parsedEdad) && parsedEdad >= 4
          ? parsedEdad
          : undefined,
      categoria: sanitizeText(categoria, 32) || undefined,
      posicion: sanitizeText(posicion, 8).toUpperCase() || 'JUG',
      pieHabil,
      observacionesTecnicas: sanitizeMultilineText(observacionesTecnicas, 600) || undefined,
      fotoDataUrl,
      perfilFisico: {
        ...(validPeso !== undefined ? { pesoKg: validPeso } : {}),
        ...(validAltura !== undefined ? { alturaCm: validAltura } : {}),
        estadoFisico,
        historialCargas,
      },
    };
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setIsCompressing(true);
    try {
      const compressed = await compressPlayerPhotoFile(file, 256, 0.75);
      setFotoDataUrl(compressed.dataUrl);
      setPhotoInfo(
        `${compressed.width}x${compressed.height}px • ${Math.max(
          1,
          Math.round(compressed.byteSize / 1024)
        )} KB`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo procesar la foto seleccionada.'
      );
    } finally {
      setIsCompressing(false);
    }
  };

  const handleAddLoadRecord = () => {
    const rpeVal = Math.round(Math.max(1, Math.min(10, parseInt(loadRpe, 10) || 5)));
    const minVal = Math.round(Math.max(0, Math.min(600, parseInt(loadMinutos, 10) || 0)));
    const newRec: PhysicalLoadRecord = {
      id: `pf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      fecha: sanitizeText(loadFecha, 20) || new Date().toISOString().slice(0, 10),
      rpe: rpeVal,
      minutos: minVal,
      notas: sanitizeMultilineText(loadNotas, 240),
    };
    setHistorialCargas((prev) => [newRec, ...prev]);
    setLoadNotas('');
  };

  const handleDeleteLoadRecord = (id: string) => {
    setHistorialCargas((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const updated = buildDraftPlayer();
    const ok = onSave(updated);
    if (ok === false) {
      setErrorMsg(
        'Límite de almacenamiento del navegador alcanzado (QuotaExceededError). Quita fotos antiguas o reduce el historial para guardar.'
      );
      return;
    }
    onClose();
  };

  const handleDownloadPdf = async () => {
    setErrorMsg(null);
    if (!canUseFeature('playerSheetDownload')) {
      openUpgradeModal('playerSheetDownload');
      return;
    }
    try {
      const { exportPlayerProfilePdf } = await import('../../utils/exportPdf');
      await exportPlayerProfilePdf(buildDraftPlayer(), teamAppearance);
      await consumeFeature('playerSheetDownload');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo generar la ficha PDF del jugador.'
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-3"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-label={`Ficha individual de ${player.nombre}`}
        onPointerDown={(e) => e.stopPropagation()}
        className="bg-slate-900 border border-slate-700 rounded-2xl w-[95vw] max-w-2xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 px-3 sm:px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-950/75">
          <div className="flex items-center gap-2.5 min-w-0">
            {fotoDataUrl ? (
              <img
                src={fotoDataUrl}
                alt={`Foto de perfil de ${nombre || player.nombre}`}
                width={36}
                height={36}
                decoding="async"
                className="w-9 h-9 rounded-full object-cover border-2 shrink-0"
                style={{ borderColor: teamColor }}
              />
            ) : (
              <span
                className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-black border-2 border-white shrink-0"
                style={{ backgroundColor: teamColor, color: teamText }}
              >
                {dorsal || player.dorsal}
              </span>
            )}
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-white truncate">
                Ficha de Jugador — {[nombre, apellido].filter(Boolean).join(' ') || player.nombre}
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                {teamName} • Dorsal #{dorsal || player.dorsal} • {posicion || 'JUG'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ficha de jugador"
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0 touch-manipulation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 2 Tabs */}
        <div className="shrink-0 px-3 sm:px-4 pt-2.5 flex items-center gap-2 border-b border-slate-800 pb-2.5 bg-slate-950/40">
          <button
            type="button"
            onClick={() => setActiveTab('perfil')}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-all touch-manipulation ${
              activeTab === 'perfil'
                ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300'
                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <User className="w-4 h-4" />
            <span>Perfil</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('pf')}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-all touch-manipulation ${
              activeTab === 'pf'
                ? 'bg-sky-600/20 border-sky-500 text-sky-300'
                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span>Preparación Física (PF)</span>
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar p-3 sm:p-4 space-y-4">
            {activeTab === 'perfil' ? (
              <>
                {/* Avatar Uploader */}
                <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-wrap items-center gap-3">
                  <div className="relative w-16 h-16 sm:w-20 sm:h-20 shrink-0">
                    {fotoDataUrl ? (
                      <img
                        src={fotoDataUrl}
                        alt={`Foto de perfil de ${nombre || player.nombre}`}
                        width={80}
                        height={80}
                        decoding="async"
                        className="w-full h-full rounded-full object-cover border-[3px] shadow-lg"
                        style={{ borderColor: teamColor }}
                      />
                    ) : (
                      <div
                        className="w-full h-full rounded-full flex items-center justify-center text-xl font-black border-2 border-white/90"
                        style={{ backgroundColor: teamColor, color: teamText }}
                      >
                        {dorsal || player.dorsal}
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-[180px] space-y-1.5">
                    <div className="text-xs font-bold text-white">
                      Foto del Jugador (sincronizada en cancha y exportaciones)
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Se comprime automáticamente en tu dispositivo (máx. 256×256px JPEG).
                      {photoInfo ? (
                        <span className="text-emerald-400 font-semibold ml-1">
                          ({photoInfo})
                        </span>
                      ) : null}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoSelect}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={isCompressing}
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 touch-manipulation"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>{isCompressing ? 'Comprimiendo...' : 'Subir / Cámara'}</span>
                      </button>

                      {fotoDataUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setFotoDataUrl(undefined);
                            setPhotoInfo(null);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-red-950/70 border border-slate-700 hover:border-red-700/60 text-slate-300 hover:text-red-300 text-xs font-semibold flex items-center gap-1 touch-manipulation"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Quitar</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Profile Inputs Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Nombre corto / de pila
                    </label>
                    <input
                      type="text"
                      value={nombre}
                      onChange={(e) => setNombre(e.target.value)}
                      required
                      maxLength={24}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Apellido
                    </label>
                    <input
                      type="text"
                      value={apellido}
                      onChange={(e) => setApellido(e.target.value)}
                      placeholder="Ej: Fernández"
                      maxLength={40}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Fecha de nacimiento
                    </label>
                    <input
                      type="date"
                      value={fechaNacimiento}
                      onChange={(e) => {
                        const nextDob = e.target.value;
                        setFechaNacimiento(nextDob);
                        const computed = calculateAgeFromDob(nextDob);
                        if (computed !== undefined) {
                          setEdad(String(computed));
                        }
                      }}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Edad
                      </label>
                      <input
                        type="number"
                        min={4}
                        max={80}
                        value={edad}
                        onChange={(e) => setEdad(e.target.value)}
                        placeholder="Ej: 22"
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Categoría
                      </label>
                      <input
                        type="text"
                        value={categoria}
                        onChange={(e) => setCategoria(e.target.value)}
                        placeholder="Primera / Sub-19"
                        maxLength={32}
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Dorsal
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={99}
                        value={dorsal}
                        onChange={(e) => setDorsal(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-bold text-center"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Posición principal
                      </label>
                      <input
                        type="text"
                        value={posicion}
                        onChange={(e) => setPosicion(e.target.value)}
                        maxLength={8}
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white uppercase text-center"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Pie hábil
                    </label>
                    <select
                      value={pieHabil}
                      onChange={(e) => setPieHabil(e.target.value as PreferredFoot)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                    >
                      {PREFERRED_FEET.map((foot) => (
                        <option key={foot} value={foot}>
                          {foot}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Observaciones técnicas y tácticas
                  </label>
                  <textarea
                    rows={3}
                    maxLength={600}
                    value={observacionesTecnicas}
                    onChange={(e) => setObservacionesTecnicas(e.target.value)}
                    placeholder="Perfilación en recepción, juego aéreo, coberturas, balón detenido..."
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white resize-none"
                  />
                </div>
              </>
            ) : (
              <>
                {/* Biometrics & Status */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Peso (kg)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min={20}
                      max={200}
                      value={pesoKg}
                      onChange={(e) => setPesoKg(e.target.value)}
                      placeholder="Ej: 74.5"
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Altura (cm)
                    </label>
                    <input
                      type="number"
                      min={100}
                      max={230}
                      value={alturaCm}
                      onChange={(e) => setAlturaCm(e.target.value)}
                      placeholder="Ej: 178"
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 flex flex-col justify-center">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      IMC Calculado
                    </span>
                    <span className="text-base font-extrabold text-sky-300 mt-0.5">
                      {liveBmi !== null ? `${liveBmi} kg/m²` : '—'}
                    </span>
                  </div>
                </div>

                {/* Physical Status Selector */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1.5">
                    Estado Físico Actual
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {PHYSICAL_STATUSES.map((st) => {
                      const active = estadoFisico === st;
                      const styleMap: Record<PhysicalStatus, string> = {
                        Apto: active
                          ? 'bg-emerald-600/25 border-emerald-400 text-emerald-200'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600',
                        Diferenciado: active
                          ? 'bg-amber-600/25 border-amber-400 text-amber-200'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600',
                        Lesionado: active
                          ? 'bg-red-600/25 border-red-400 text-red-200'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600',
                      };
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setEstadoFisico(st)}
                          className={`py-2 px-2 rounded-xl border text-xs font-bold transition-all touch-manipulation ${styleMap[st]}`}
                        >
                          {st}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Add Load History Record */}
                <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5">
                  <div className="text-xs font-bold text-sky-300">
                    Registrar Carga Física / Sesión
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-0.5">Fecha</label>
                      <input
                        type="date"
                        value={loadFecha}
                        onChange={(e) => setLoadFecha(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-0.5">
                        RPE (1–10)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={loadRpe}
                        onChange={(e) => setLoadRpe(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white text-center"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-0.5">
                        Minutos / Vol.
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={600}
                        value={loadMinutos}
                        onChange={(e) => setLoadMinutos(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white text-center"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={handleAddLoadRecord}
                        className="w-full py-1.5 px-2.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold flex items-center justify-center gap-1 touch-manipulation"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Agregar</span>
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={loadNotas}
                    onChange={(e) => setLoadNotas(e.target.value)}
                    placeholder="Notas del PF (ej: Alta intensidad aeróbica, molestias en isquio...)"
                    maxLength={240}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                </div>

                {/* Load History List */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-300">
                    <span>Historial de Cargas ({historialCargas.length})</span>
                    {historialCargas.length > 0 && (
                      <span className="text-[11px] font-normal text-slate-400">
                        Total: {historialCargas.reduce((a, r) => a + r.minutos, 0)} min
                      </span>
                    )}
                  </div>

                  {historialCargas.length === 0 ? (
                    <p className="text-center text-xs text-slate-300 py-4 bg-slate-950/60 border border-slate-800/80 rounded-xl">
                      Sin registros físicos cargados todavía.
                    </p>
                  ) : (
                    historialCargas.map((rec) => (
                      <div
                        key={rec.id}
                        className="flex items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-slate-300">{rec.fecha}</span>
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-300 text-[10px] font-bold">
                              RPE {rec.rpe}/10
                            </span>
                            <span className="text-slate-200 font-semibold">
                              {rec.minutos} min
                            </span>
                            <span className="text-emerald-400 font-mono text-[10px]">
                              ({rec.rpe * rec.minutos} UA)
                            </span>
                          </div>
                          {rec.notas && (
                            <p className="text-[11px] text-slate-400 mt-0.5 break-words">
                              {rec.notas}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteLoadRecord(rec.id)}
                          title="Eliminar registro"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-800 shrink-0 touch-manipulation"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}

            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-red-950/70 border border-red-700 text-red-200 text-xs">
                {errorMsg}
              </div>
            )}
          </div>

          {/* Footer Action Bar */}
          <div className="shrink-0 px-3 sm:px-4 py-2.5 border-t border-slate-800 bg-slate-950/70 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="px-3 py-2 rounded-xl bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/50 text-amber-200 text-xs font-bold flex items-center gap-1.5 touch-manipulation"
            >
              <FileText className="w-4 h-4 text-amber-400" />
              <span>Descargar Ficha PDF</span>
            </button>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 touch-manipulation"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 shadow touch-manipulation"
              >
                <Check className="w-4 h-4" />
                <span>Guardar Ficha</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
