/**
 * Value normalization: CSS lengths to px, font weights to numbers.
 * Rem base is 16px (documented in docs/token-naming.md).
 */

import { ExtractError } from "./errors.js";

export const REM_BASE_PX = 16;

export interface ParsedLength {
  /** Value normalized to CSS px. */
  px: number;
  /** Original unit in the source ("px" | "rem"; unitless numbers count as "px"). */
  unit: string;
}

const LENGTH_RE = /^(-?\d*\.?\d+)(px|rem)?$/;

/**
 * Parse a CSS length into px. Supports `px`, `rem` (x16), and bare numbers
 * (treated as px). Anything else (calc(), %, var(), em, keywords) is
 * unparseable and aborts extraction.
 */
export function parseLength(raw: string | number, context: string): ParsedLength {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      throw new ExtractError(`Unparseable length for ${context}: non-finite number.`);
    }
    return { px: raw, unit: "px" };
  }
  const m = LENGTH_RE.exec(raw.trim());
  if (m === null || m[1] === undefined) {
    throw new ExtractError(
      `Unparseable length for ${context}: ${JSON.stringify(raw)}. Supported: px, rem (1rem = ${REM_BASE_PX}px), or a bare number (px).`,
    );
  }
  const value = Number(m[1]);
  const unit = m[2] ?? "px";
  return { px: unit === "rem" ? value * REM_BASE_PX : value, unit };
}

/**
 * Parse a line-height into px. Unitless values are multipliers of the given
 * font size in px; otherwise the same rules as parseLength apply.
 */
export function parseLineHeight(raw: string | number, fontSizePx: number, context: string): number {
  if (typeof raw === "number") return raw * fontSizePx;
  const trimmed = raw.trim();
  if (/^-?\d*\.?\d+$/.test(trimmed)) {
    return Number(trimmed) * fontSizePx;
  }
  return parseLength(trimmed, context).px;
}

const WEIGHT_KEYWORDS: Record<string, number> = { normal: 400, bold: 700 };

/** Parse a font weight: 100–900 number or "normal"/"bold" keyword. */
export function parseFontWeight(raw: string | number, context: string): number {
  if (typeof raw === "number") {
    if (raw >= 100 && raw <= 900) return raw;
    throw new ExtractError(`Unparseable font weight for ${context}: ${raw} (expected 100-900).`);
  }
  const trimmed = raw.trim().toLowerCase();
  const keyword = WEIGHT_KEYWORDS[trimmed];
  if (keyword !== undefined) return keyword;
  const n = Number(trimmed);
  if (Number.isFinite(n) && n >= 100 && n <= 900) return n;
  throw new ExtractError(
    `Unparseable font weight for ${context}: ${JSON.stringify(raw)} (expected a number 100-900, "normal", or "bold").`,
  );
}

/**
 * Normalize a font-family value to its first family name, quotes stripped:
 * `"IBM Plex Sans", sans-serif` -> `IBM Plex Sans`. Arrays take the first entry.
 */
export function parseFontFamily(raw: unknown, context: string): string {
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (typeof first !== "string" || first.trim().length === 0) {
    throw new ExtractError(`Unparseable font family for ${context}: expected a non-empty string or string array.`);
  }
  const head = first.split(",")[0] ?? first;
  const family = head.trim().replace(/^["']|["']$/g, "").trim();
  if (family.length === 0) {
    throw new ExtractError(`Unparseable font family for ${context}: ${JSON.stringify(raw)}.`);
  }
  return family;
}
