export type DeviceCategory = 'desktop' | 'tablet' | 'mobile';

export interface DeviceFingerprint {
  machineHash: string;
  deviceType: DeviceCategory;
  deviceName: string;
  legacyMachineHash?: string | null;
}

export const DEVICE_CATEGORY_META: Readonly<
  Record<
    DeviceCategory,
    { label: string; articleLabel: string; slotTitle: string }
  >
> = {
  desktop: {
    label: 'PC',
    articleLabel: 'una PC',
    slotTitle: 'PC / Computadora',
  },
  tablet: {
    label: 'Tablet',
    articleLabel: 'una Tablet',
    slotTitle: 'Tablet',
  },
  mobile: {
    label: 'Teléfono',
    articleLabel: 'un Teléfono',
    slotTitle: 'Teléfono',
  },
};

interface NavigatorUserAgentData {
  platform?: string;
  mobile?: boolean;
}

interface NavigatorWithClientHints extends Navigator {
  userAgentData?: NavigatorUserAgentData;
  deviceMemory?: number;
}

type CanonicalPlatform =
  | 'windows'
  | 'macos'
  | 'ipados'
  | 'ios'
  | 'android'
  | 'chromeos'
  | 'linux'
  | string;

let cachedFingerprintPromise: Promise<DeviceFingerprint> | null = null;
let cachedLegacyHashPromise: Promise<string | null> | null = null;

function getExtendedNavigator(): NavigatorWithClientHints | null {
  if (typeof navigator === 'undefined') return null;
  return navigator as NavigatorWithClientHints;
}

function hasRealTouchScreen(nav: NavigatorWithClientHints): boolean {
  const maxTouchPoints =
    typeof nav.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0;
  return (
    maxTouchPoints > 0 ||
    (typeof window !== 'undefined' && 'ontouchstart' in window)
  );
}

function isCoarseTouchPrimaryPointer(): boolean {
  if (
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return false;
  }
  try {
    return (
      window.matchMedia('(pointer: coarse)').matches &&
      !window.matchMedia('(pointer: fine)').matches
    );
  } catch {
    return false;
  }
}

function isLinuxArmSignature(
  rawPlatform: string,
  ua: string,
  chPlatform: string
): boolean {
  const combined = `${rawPlatform} ${ua} ${chPlatform}`;
  return (
    /Linux\s*(arm|aarch64)/i.test(combined) ||
    /\b(aarch64|armv\d+\w*)\b/i.test(rawPlatform)
  );
}

function isAppleTouchDesktopSpoof(
  ua: string,
  rawPlatform: string,
  chPlatform: string,
  maxTouchPoints: number
): boolean {
  return (
    maxTouchPoints > 1 &&
    (/Macintosh/i.test(ua) ||
      rawPlatform === 'MacIntel' ||
      /macOS/i.test(chPlatform))
  );
}

function isAndroidOrTouchArmContext(nav: NavigatorWithClientHints): boolean {
  const ua = nav.userAgent || '';
  const rawPlatform = nav.platform || '';
  const chPlatform = nav.userAgentData?.platform || '';
  const combined = `${rawPlatform} ${ua} ${chPlatform}`;
  const hasTouch = hasRealTouchScreen(nav);

  if (
    /Android/i.test(ua) ||
    /Android/i.test(chPlatform) ||
    /Android/i.test(rawPlatform)
  ) {
    return true;
  }

  if (hasTouch && isLinuxArmSignature(rawPlatform, ua, chPlatform)) {
    return true;
  }

  if (
    hasTouch &&
    !/CrOS|Chrome\s?OS|Win|Mac/i.test(combined) &&
    /Linux/i.test(combined) &&
    isCoarseTouchPrimaryPointer()
  ) {
    return true;
  }

  return false;
}

function getCanonicalPlatform(): CanonicalPlatform {
  const nav = getExtendedNavigator();
  if (!nav) return 'unknown';

  const ua = nav.userAgent || '';
  const rawPlatform = nav.platform || '';
  const chPlatform = nav.userAgentData?.platform || '';
  const maxTouchPoints =
    typeof nav.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0;

  if (/iPad/i.test(ua)) {
    return 'ipados';
  }
  if (/iPhone|iPod/i.test(ua) || /iPhone|iPod/i.test(rawPlatform)) {
    return 'ios';
  }
  if (isAppleTouchDesktopSpoof(ua, rawPlatform, chPlatform, maxTouchPoints)) {
    const screenMin = getNormalizedScreenMin();
    return screenMin > 0 && screenMin < 600 ? 'ios' : 'ipados';
  }
  if (isAndroidOrTouchArmContext(nav)) {
    return 'android';
  }
  if (/CrOS/i.test(ua) || /Chrome\s?OS/i.test(chPlatform)) {
    return 'chromeos';
  }
  if (/Win/i.test(chPlatform) || /Win/i.test(rawPlatform) || /Windows/i.test(ua)) {
    return 'windows';
  }
  if (/Mac/i.test(chPlatform) || /Mac/i.test(rawPlatform) || /Macintosh/i.test(ua)) {
    return 'macos';
  }
  if (/Linux/i.test(chPlatform) || /Linux/i.test(rawPlatform) || /Linux/i.test(ua)) {
    return 'linux';
  }

  return (chPlatform || rawPlatform || 'unknown').trim().toLowerCase() || 'unknown';
}

export const STABLE_DEVICE_ID_KEY = 'ptia_stable_device_id_v2';
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365 * 5; // 5 years

function getNormalizedScreenMin(): number {
  if (typeof window === 'undefined') return 0;
  const rawWidth =
    typeof window.screen?.width === 'number' && Number.isFinite(window.screen.width)
      ? Math.max(0, Math.round(window.screen.width))
      : 0;
  const rawHeight =
    typeof window.screen?.height === 'number' && Number.isFinite(window.screen.height)
      ? Math.max(0, Math.round(window.screen.height))
      : 0;
  return Math.min(rawWidth, rawHeight);
}

function readCookieValue(name: string): string | null {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') {
    return null;
  }
  const encodedPrefix = `${encodeURIComponent(name)}=`;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(encodedPrefix)) {
      const raw = trimmed.slice(encodedPrefix.length).trim();
      try {
        const decoded = decodeURIComponent(raw).trim();
        if (decoded) return decoded;
      } catch {
        if (raw) return raw;
      }
    }
  }
  return null;
}

function writeCookieValue(name: string, value: string): void {
  if (typeof document === 'undefined') return;
  try {
    const secureFlag =
      typeof window !== 'undefined' && window.location?.protocol === 'https:'
        ? '; Secure'
        : '';
    document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(
      value
    )}; path=/; max-age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secureFlag}`;
  } catch {
    // Ignore cookie write failures in restricted environments
  }
}

function generateRandomDeviceToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().toLowerCase();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Reads or creates a persistent per-installation device ID redundantly stored in
 * both `localStorage` and a first-party `cookie`, cross-syncing both stores so
 * Chrome and the installed PWA on the same Tablet/Phone always share the exact same ID.
 */
export function getOrCreateStableDeviceId(): string {
  let fromStorage: string | null = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const val = window.localStorage.getItem(STABLE_DEVICE_ID_KEY);
      if (val && val.trim().length >= 8) {
        fromStorage = val.trim();
      }
    }
  } catch {
    fromStorage = null;
  }

  const fromCookie = readCookieValue(STABLE_DEVICE_ID_KEY);
  const resolved = fromCookie || fromStorage || generateRandomDeviceToken();

  // Cross-sync both redundant stores so Chrome <-> PWA stay locked to the same ID
  if (fromStorage !== resolved) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(STABLE_DEVICE_ID_KEY, resolved);
      }
    } catch {
      // Ignore storage quota/private-mode errors
    }
  }
  if (fromCookie !== resolved) {
    writeCookieValue(STABLE_DEVICE_ID_KEY, resolved);
  }

  return resolved;
}

export interface StableHardwarePayloadInput {
  canonicalPlatform: CanonicalPlatform;
  hardwareConcurrency: number;
  deviceMemory: number | 'na';
  hasTouch: boolean;
  stableDeviceId: string;
}

/**
 * Pure deterministic payload builder excluding ALL volatile properties
 * (no innerWidth/innerHeight, screen dimensions, orientation, devicePixelRatio,
 * zoom, WebGL, or standalone PWA display-mode).
 */
export function buildStableFingerprintPayload(
  input: StableHardwarePayloadInput
): string {
  const safeCores =
    typeof input.hardwareConcurrency === 'number' &&
    Number.isFinite(input.hardwareConcurrency) &&
    input.hardwareConcurrency > 0
      ? Math.round(input.hardwareConcurrency)
      : 0;
  const safeMem =
    typeof input.deviceMemory === 'number' &&
    Number.isFinite(input.deviceMemory) &&
    input.deviceMemory > 0
      ? input.deviceMemory
      : 'na';
  const touchToken = input.hasTouch ? 'touch' : 'no-touch';
  const safePlatform = (input.canonicalPlatform || 'unknown').trim().toLowerCase();
  const safeId = (input.stableDeviceId || 'anon').trim();

  return [
    'v2-stable',
    safePlatform,
    safeCores,
    safeMem,
    touchToken,
    safeId,
  ].join('|');
}

function encodeUtf8Bytes(input: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input);
  }
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
        bytes.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f)
        );
      } else {
        bytes.push(0xef, 0xbf, 0xbd);
      }
    } else {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(bytes);
}

function sha256FallbackHex(input: string): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ]);

  const bytes = encodeUtf8Bytes(input);
  const bitLenHi = Math.floor((bytes.length * 8) / 0x100000000);
  const bitLenLo = (bytes.length * 8) >>> 0;

  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => ((x >>> n) | (x << (32 - n))) >>> 0;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = (rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3)) >>> 0;
      const s1 = (rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10)) >>> 0;
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let a = H[0];
    let b = H[1];
    let c = H[2];
    let d = H[3];
    let e = H[4];
    let f = H[5];
    let g = H[6];
    let h = H[7];

    for (let i = 0; i < 64; i += 1) {
      const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}

async function sha256Hex(input: string): Promise<string> {
  if (
    typeof window !== 'undefined' &&
    window.crypto?.subtle?.digest &&
    typeof TextEncoder !== 'undefined'
  ) {
    try {
      const data = new TextEncoder().encode(input);
      const digest = await window.crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      return sha256FallbackHex(input);
    }
  }
  return sha256FallbackHex(input);
}

export function classifyDeviceCategory(): DeviceCategory {
  const nav = getExtendedNavigator();
  if (!nav) return 'desktop';

  const ua = nav.userAgent || '';
  const rawPlatform = nav.platform || '';
  const chPlatform = nav.userAgentData?.platform || '';
  const maxTouchPoints =
    typeof nav.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0;
  const screenMin = getNormalizedScreenMin();
  const canonicalPlatform = getCanonicalPlatform();

  // Priority 1: Apple iPad / iPhone (including Desktop Mode where iPadOS/iOS spoofs Macintosh / MacIntel)
  if (/iPad/i.test(ua)) {
    return 'tablet';
  }

  if (/iPhone|iPod/i.test(ua) || /iPhone|iPod/i.test(rawPlatform)) {
    return 'mobile';
  }

  if (isAppleTouchDesktopSpoof(ua, rawPlatform, chPlatform, maxTouchPoints)) {
    return screenMin > 0 && screenMin < 600 ? 'mobile' : 'tablet';
  }

  // Priority 2: Explicit tablet UA
  if (/Tablet|PlayBook|Silk|Kindle/i.test(ua)) {
    return 'tablet';
  }

  // Priority 3: Android & touch Linux ARM / coarse-touch Linux (never desktop when touch)
  if (isAndroidOrTouchArmContext(nav)) {
    if (screenMin >= 600) {
      return 'tablet';
    }
    if (screenMin > 0 && screenMin < 600) {
      return 'mobile';
    }
    return /Mobile/i.test(ua) || nav.userAgentData?.mobile === true
      ? 'mobile'
      : 'tablet';
  }

  // Priority 4: Other mobile UAs / Client Hints
  if (
    nav.userAgentData?.mobile === true ||
    /Mobi|Windows Phone|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua)
  ) {
    return 'mobile';
  }

  // Priority 5: Non-desktop-OS generic touch fallback
  const isDesktopOs =
    canonicalPlatform === 'windows' ||
    canonicalPlatform === 'macos' ||
    canonicalPlatform === 'linux' ||
    canonicalPlatform === 'chromeos';

  if (hasRealTouchScreen(nav) && !isDesktopOs) {
    if (screenMin > 0 && screenMin < 600) {
      return 'mobile';
    }
    if (screenMin >= 600 && screenMin <= 1100) {
      return 'tablet';
    }
  }

  return 'desktop';
}

export function buildReadableDeviceName(deviceType: DeviceCategory): string {
  const canonicalPlatform = getCanonicalPlatform();

  if (deviceType === 'tablet') {
    if (canonicalPlatform === 'ipados') return 'iPad';
    if (canonicalPlatform === 'android') return 'Tablet Android';
    return 'Tablet';
  }

  if (deviceType === 'mobile') {
    if (canonicalPlatform === 'ios') return 'iPhone';
    if (canonicalPlatform === 'android') return 'Teléfono Android';
    return 'Teléfono móvil';
  }

  if (canonicalPlatform === 'windows') return 'PC Windows';
  if (canonicalPlatform === 'macos') return 'Mac';
  if (canonicalPlatform === 'chromeos') return 'Chromebook';
  if (canonicalPlatform === 'linux') return 'PC Linux';
  return 'PC de escritorio';
}

async function computeDeviceFingerprint(): Promise<DeviceFingerprint> {
  const nav = getExtendedNavigator();
  const canonicalPlatform = getCanonicalPlatform();
  const hardwareConcurrency =
    nav &&
    typeof nav.hardwareConcurrency === 'number' &&
    Number.isFinite(nav.hardwareConcurrency)
      ? nav.hardwareConcurrency
      : 0;
  const deviceMemory: number | 'na' =
    nav &&
    typeof nav.deviceMemory === 'number' &&
    Number.isFinite(nav.deviceMemory)
      ? nav.deviceMemory
      : 'na';
  const hasTouch = nav ? hasRealTouchScreen(nav) : false;
  const stableDeviceId = getOrCreateStableDeviceId();

  const payload = buildStableFingerprintPayload({
    canonicalPlatform,
    hardwareConcurrency,
    deviceMemory,
    hasTouch,
    stableDeviceId,
  });

  const machineHash = await sha256Hex(payload);
  const deviceType = classifyDeviceCategory();
  const deviceName = buildReadableDeviceName(deviceType);

  return {
    machineHash,
    deviceType,
    deviceName,
  };
}

export function resetCachedDeviceFingerprint(): void {
  cachedFingerprintPromise = null;
  cachedLegacyHashPromise = null;
}

function getLegacyNormalizedScreenMetrics(): {
  screenMin: number;
  screenMax: number;
  colorDepth: number;
  devicePixelRatio: number;
} {
  if (typeof window === 'undefined') {
    return { screenMin: 0, screenMax: 0, colorDepth: 24, devicePixelRatio: 1 };
  }

  const rawWidth =
    typeof window.screen?.width === 'number' && Number.isFinite(window.screen.width)
      ? Math.max(0, Math.round(window.screen.width))
      : 0;
  const rawHeight =
    typeof window.screen?.height === 'number' && Number.isFinite(window.screen.height)
      ? Math.max(0, Math.round(window.screen.height))
      : 0;

  const screenMin = Math.min(rawWidth, rawHeight);
  const screenMax = Math.max(rawWidth, rawHeight);
  const colorDepth =
    typeof window.screen?.colorDepth === 'number' &&
    Number.isFinite(window.screen.colorDepth) &&
    window.screen.colorDepth > 0
      ? Math.round(window.screen.colorDepth)
      : 24;
  const dprRaw =
    typeof window.devicePixelRatio === 'number' &&
    Number.isFinite(window.devicePixelRatio) &&
    window.devicePixelRatio > 0
      ? window.devicePixelRatio
      : 1;
  const devicePixelRatio = Number(dprRaw.toFixed(2));

  return { screenMin, screenMax, colorDepth, devicePixelRatio };
}

function getLegacyWebGLSignature(): { vendor: string; renderer: string } {
  if (typeof document === 'undefined') {
    return { vendor: 'unknown', renderer: 'unknown' };
  }

  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    if (!gl) {
      return { vendor: 'no-webgl', renderer: 'no-webgl' };
    }

    try {
      const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
      const rawVendor = debugExt
        ? gl.getParameter(debugExt.UNMASKED_VENDOR_WEBGL)
        : gl.getParameter(gl.VENDOR);
      const rawRenderer = debugExt
        ? gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER);

      const normalize = (val: unknown, fallback: string): string =>
        typeof val === 'string' && val.trim()
          ? val.replace(/\s+/g, ' ').trim().toLowerCase()
          : fallback;

      return {
        vendor: normalize(rawVendor, 'unknown-vendor'),
        renderer: normalize(rawRenderer, 'unknown-renderer'),
      };
    } finally {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    return { vendor: 'webgl-error', renderer: 'webgl-error' };
  }
}

export interface LegacyHardwarePayloadInput {
  screenMin: number;
  screenMax: number;
  colorDepth: number;
  devicePixelRatio: number;
  canonicalPlatform: CanonicalPlatform;
  hardwareConcurrency: number;
  deviceMemory: number | 'na';
  timeZone: string;
  language: string;
  webglVendor: string;
  webglRenderer: string;
}

/**
 * Exact read-only v1 payload formula from commit 42441a15~1, used exclusively
 * for silent 1-to-1 migration of previously authorized devices to v2-stable.
 */
export function buildLegacyFingerprintPayload(
  input: LegacyHardwarePayloadInput
): string {
  return [
    'v1',
    input.screenMin,
    input.screenMax,
    input.colorDepth,
    input.devicePixelRatio,
    input.canonicalPlatform,
    input.hardwareConcurrency,
    input.deviceMemory,
    input.timeZone,
    input.language,
    input.webglVendor,
    input.webglRenderer,
  ].join('|');
}

/**
 * Computes the read-only legacy v1 device hash (from commit 42441a15~1) safely
 * wrapped in try/catch so missing browser APIs (e.g. WebGL) can never break auth.
 */
export function getLegacyDeviceFingerprint(): Promise<string | null> {
  if (!cachedLegacyHashPromise) {
    cachedLegacyHashPromise = (async (): Promise<string | null> => {
      try {
        const nav = getExtendedNavigator();
        const { screenMin, screenMax, colorDepth, devicePixelRatio } =
          getLegacyNormalizedScreenMetrics();
        const canonicalPlatform = getCanonicalPlatform();
        const hardwareConcurrency =
          nav &&
          typeof nav.hardwareConcurrency === 'number' &&
          Number.isFinite(nav.hardwareConcurrency)
            ? nav.hardwareConcurrency
            : 0;
        const deviceMemory: number | 'na' =
          nav &&
          typeof nav.deviceMemory === 'number' &&
          Number.isFinite(nav.deviceMemory)
            ? nav.deviceMemory
            : 'na';

        let timeZone = 'unknown';
        try {
          timeZone =
            Intl.DateTimeFormat().resolvedOptions().timeZone?.toLowerCase() ||
            'unknown';
        } catch {
          timeZone = 'unknown';
        }

        const language = (nav?.language || 'unknown').trim().toLowerCase();
        const webgl = getLegacyWebGLSignature();

        const payload = buildLegacyFingerprintPayload({
          screenMin,
          screenMax,
          colorDepth,
          devicePixelRatio,
          canonicalPlatform,
          hardwareConcurrency,
          deviceMemory,
          timeZone,
          language,
          webglVendor: webgl.vendor,
          webglRenderer: webgl.renderer,
        });

        return await sha256Hex(payload);
      } catch {
        return null;
      }
    })();
  }
  return cachedLegacyHashPromise;
}

export function getDeviceFingerprint(): Promise<DeviceFingerprint> {
  if (!cachedFingerprintPromise) {
    cachedFingerprintPromise = computeDeviceFingerprint().catch((err) => {
      cachedFingerprintPromise = null;
      throw err;
    });
  }
  return cachedFingerprintPromise;
}
