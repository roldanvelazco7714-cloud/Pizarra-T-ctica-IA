const AI_RATE_LIMIT_STORAGE_KEY = 'pizarra_tactica_ai_ratelimit_v1';

export const AI_COOLDOWN_MS = 8000;
export const AI_WINDOW_MS = 60000;
export const AI_MAX_REQUESTS_PER_MINUTE = 4;
export const VOICE_APPLY_COOLDOWN_MS = 2500;

export interface RateLimitStatus {
  allowed: boolean;
  retryAfterMs: number;
  reason?: 'cooldown' | 'window_limit';
  remainingInWindow: number;
}

let memoryTimestamps: number[] = [];

function filterValidTimestamps(rawList: unknown, now: number): number[] {
  if (!Array.isArray(rawList)) return [];
  const cutoff = now - AI_WINDOW_MS;
  const maxAllowed = now + 5000;
  return rawList
    .filter(
      (item): item is number =>
        typeof item === 'number' &&
        Number.isFinite(item) &&
        item > cutoff &&
        item <= maxAllowed
    )
    .sort((a, b) => a - b);
}

function readTimestamps(now: number): number[] {
  let source: unknown = memoryTimestamps;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(AI_RATE_LIMIT_STORAGE_KEY);
      if (raw) {
        source = JSON.parse(raw) as unknown;
      }
    }
  } catch {
    source = memoryTimestamps;
  }

  const cleaned = filterValidTimestamps(source, now);
  memoryTimestamps = cleaned;
  return cleaned;
}

function persistTimestamps(timestamps: number[]): void {
  memoryTimestamps = timestamps;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        AI_RATE_LIMIT_STORAGE_KEY,
        JSON.stringify(timestamps)
      );
    }
  } catch {
    // Fallback cleanly to in-memory tracking if storage is blocked or full
  }
}

export function checkAiRateLimit(now: number = Date.now()): RateLimitStatus {
  const recent = readTimestamps(now);
  const lastTs = recent[recent.length - 1];
  const cooldownRemaining =
    lastTs !== undefined && now - lastTs < AI_COOLDOWN_MS
      ? Math.max(0, AI_COOLDOWN_MS - (now - lastTs))
      : 0;
  const windowRemaining =
    recent.length >= AI_MAX_REQUESTS_PER_MINUTE
      ? Math.max(0, AI_WINDOW_MS - (now - recent[0]))
      : 0;
  const remainingInWindow = Math.max(
    0,
    AI_MAX_REQUESTS_PER_MINUTE - recent.length
  );

  if (cooldownRemaining > 0 || windowRemaining > 0) {
    const useWindowReason = windowRemaining > cooldownRemaining;
    return {
      allowed: false,
      retryAfterMs: Math.max(cooldownRemaining, windowRemaining),
      reason: useWindowReason ? 'window_limit' : 'cooldown',
      remainingInWindow,
    };
  }

  return {
    allowed: true,
    retryAfterMs: 0,
    remainingInWindow,
  };
}

export function recordAiRequest(now: number = Date.now()): void {
  const recent = readTimestamps(now);
  const next = [...recent, now].slice(-AI_MAX_REQUESTS_PER_MINUTE);
  persistTimestamps(next);
}

export function formatRateLimitMessage(status: RateLimitStatus): string {
  const secs = Math.max(1, Math.ceil(status.retryAfterMs / 1000));
  if (status.reason === 'window_limit') {
    return `Por seguridad anti-abuso (máx. ${AI_MAX_REQUESTS_PER_MINUTE} consultas/minuto), espera ${secs}s antes de realizar otra consulta IA.`;
  }
  return `Enfriamiento de seguridad activo: espera ${secs}s antes de enviar otra consulta al Asistente IA.`;
}
