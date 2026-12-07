export interface SanitizeTextOptions {
  multiline?: boolean;
  preserveEdgeSpaces?: boolean;
}

const SCRIPT_BLOCK_RE = /<script\b[^>]*>[\s\S]*?<\/script>/gi;
const STYLE_BLOCK_RE = /<style\b[^>]*>[\s\S]*?<\/style>/gi;
const HTML_TAG_RE = /<\/?[a-zA-Z][^>]*>/g;
const ANGLE_BRACKETS_RE = /[<>]/g;
const DANGEROUS_URI_RE = /\b(?:javascript|vbscript)\s*:/gi;
const DATA_HTML_URI_RE = /\bdata\s*:\s*text\/html/gi;
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const BIDI_ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB_COLOR_RE =
  /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/;

/**
 * Strips potentially malicious HTML/script payloads, dangerous URI schemes,
 * control characters, and BiDi spoofing characters while preserving Spanish text.
 */
export function sanitizeText(
  raw: unknown,
  maxLength = 200,
  options: SanitizeTextOptions = {}
): string {
  if (typeof raw !== 'string') return '';

  let clean = raw
    .replace(/\r\n?/g, '\n')
    .replace(SCRIPT_BLOCK_RE, ' ')
    .replace(STYLE_BLOCK_RE, ' ')
    .replace(HTML_TAG_RE, ' ')
    .replace(ANGLE_BRACKETS_RE, '')
    .replace(DANGEROUS_URI_RE, '')
    .replace(DATA_HTML_URI_RE, '')
    .replace(CONTROL_CHARS_RE, '')
    .replace(BIDI_ZERO_WIDTH_RE, '');

  if (!options.multiline) {
    clean = clean.replace(/\n+/g, ' ');
  } else {
    clean = clean.replace(/\n{4,}/g, '\n\n\n');
  }

  if (!options.preserveEdgeSpaces) {
    clean = clean.trim();
  }

  return maxLength > 0 ? clean.slice(0, maxLength) : clean;
}

export function sanitizeMultilineText(raw: unknown, maxLength = 1000): string {
  return sanitizeText(raw, maxLength, { multiline: true });
}

export function sanitizeTextList(
  items: ReadonlyArray<unknown>,
  maxItemLength = 240,
  maxItems = 40
): string[] {
  if (!Array.isArray(items)) return [];
  const out: string[] = [];
  for (const item of items) {
    if (out.length >= maxItems) break;
    const clean = sanitizeText(item, maxItemLength);
    if (clean) out.push(clean);
  }
  return out;
}

export function sanitizeSafeColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const candidate = raw.replace(CONTROL_CHARS_RE, '').trim();
  if (HEX_COLOR_RE.test(candidate) || RGB_COLOR_RE.test(candidate)) {
    return candidate;
  }
  return fallback;
}

export function sanitizeEmailInput(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(CONTROL_CHARS_RE, '')
    .replace(BIDI_ZERO_WIDTH_RE, '')
    .replace(ANGLE_BRACKETS_RE, '')
    .replace(/\s+/g, '')
    .trim()
    .slice(0, 254);
}
