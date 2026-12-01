import React, { useState } from 'react';
import {
  X,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ShieldCheck,
  WifiOff,
  RotateCcw,
  Cpu,
} from 'lucide-react';
import { GEMINI_MODEL_ID, validateGeminiApiKey } from '../../services/geminiService';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiKey: string;
  onSaveApiKey: (key: string) => void;
  onResetBoardToDefault: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  apiKey,
  onSaveApiKey,
  onResetBoardToDefault,
}) => {
  const [draftKey, setDraftKey] = useState(apiKey);
  const [showKey, setShowKey] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  if (!isOpen) return null;

  const handleSave = () => {
    onSaveApiKey(draftKey.trim());
    setValidationResult({
      ok: true,
      message: 'API Key guardada en el navegador (localStorage).',
    });
  };

  const handleValidate = async () => {
    setValidating(true);
    setValidationResult(null);
    onSaveApiKey(draftKey.trim());
    const res = await validateGeminiApiKey(draftKey.trim());
    setValidationResult(res);
    setValidating(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md flex flex-col shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-bold text-white">Ajustes y API Key</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-200">
              Google Gemini API Key
            </label>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Se almacena exclusivamente en el <code className="text-emerald-300">localStorage</code> de tu dispositivo y se conecta directamente con el modelo fijo <code className="text-emerald-300">{GEMINI_MODEL_ID}</code> (<code className="text-emerald-300">v1beta</code>).
            </p>
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950/80 border border-slate-800 text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-400 font-semibold">
                <Cpu className="w-3.5 h-3.5 text-emerald-400" />
                Modelo activo:
              </span>
              <span className="font-mono font-bold text-emerald-300">
                {GEMINI_MODEL_ID}
              </span>
            </div>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={draftKey}
                onChange={(e) => setDraftKey(e.target.value)}
                placeholder="AIzaSy..."
                className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 focus:outline-none rounded-xl pl-3 pr-10 py-2.5 text-xs text-white font-mono"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={handleSave}
                className="flex-1 py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white"
              >
                Guardar Key
              </button>
              <button
                type="button"
                onClick={handleValidate}
                disabled={validating}
                className="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs font-bold text-white flex items-center justify-center gap-1.5"
              >
                {validating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                <span>Validar Conexión</span>
              </button>
            </div>

            {validationResult && (
              <div
                className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                  validationResult.ok
                    ? 'bg-emerald-950/60 border-emerald-600/60 text-emerald-200'
                    : 'bg-red-950/60 border-red-600/60 text-red-200'
                }`}
              >
                {validationResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                )}
                <span>{validationResult.message}</span>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-800 space-y-2">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <WifiOff className="w-4 h-4 text-sky-400 shrink-0" />
              <span>
                <strong>Modo PWA Offline:</strong> La pizarra, tus sistemas tácticos, plantel y biblioteca funcionan sin internet.
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                onResetBoardToDefault();
                onClose();
              }}
              className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-red-950/60 border border-slate-700 hover:border-red-700/70 text-xs font-semibold text-slate-300 hover:text-red-200 flex items-center justify-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reiniciar Pizarra al Parado Inicial
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
