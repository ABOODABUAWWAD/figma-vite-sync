/**
 * CSS color string -> normalized RGBA (0..1 channels). Pure, figma-free.
 *
 * Supported forms (what the WVL-38 extractor emits verbatim from token
 * sources): #rgb, #rgba, #rrggbb, #rrggbbaa, rgb(...), rgba(...) with
 * 0-255 integer or percentage channels and 0..1 (or %) alpha.
 */

import type { RGBA } from "./types.js";

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_RE = /^rgba?\(\s*([^)]+)\)$/i;

function hexPair(s: string): number {
  return parseInt(s, 16) / 255;
}

function channel(raw: string, max: number): number | null {
  const t = raw.trim();
  if (t.endsWith("%")) {
    const n = Number(t.slice(0, -1));
    return Number.isFinite(n) ? clamp01(n / 100) : null;
  }
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return clamp01(n / max);
}

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

/** Parse a CSS color string; returns null if unsupported/malformed. */
export function parseCssColor(input: string): RGBA | null {
  const s = input.trim();
  const hex = HEX_RE.exec(s);
  if (hex !== null) {
    const h = hex[1] as string;
    if (h.length === 3 || h.length === 4) {
      const r = hexPair(h[0]! + h[0]!);
      const g = hexPair(h[1]! + h[1]!);
      const b = hexPair(h[2]! + h[2]!);
      const a = h.length === 4 ? hexPair(h[3]! + h[3]!) : 1;
      return { r, g, b, a };
    }
    const r = hexPair(h.slice(0, 2));
    const g = hexPair(h.slice(2, 4));
    const b = hexPair(h.slice(4, 6));
    const a = h.length === 8 ? hexPair(h.slice(6, 8)) : 1;
    return { r, g, b, a };
  }
  const fn = RGB_RE.exec(s);
  if (fn !== null) {
    const parts = (fn[1] as string).split(/[,/]/).map((p) => p.trim()).filter((p) => p.length > 0);
    if (parts.length !== 3 && parts.length !== 4) return null;
    const r = channel(parts[0]!, 255);
    const g = channel(parts[1]!, 255);
    const b = channel(parts[2]!, 255);
    const a = parts.length === 4 ? channel(parts[3]!, 1) : 1;
    if (r === null || g === null || b === null || a === null) return null;
    return { r, g, b, a };
  }
  return null;
}

const EPS = 1e-4;

/** Channel-wise equality with a small epsilon (round-trip through Figma). */
export function colorsEqual(a: RGBA, b: RGBA): boolean {
  return (
    Math.abs(a.r - b.r) < EPS &&
    Math.abs(a.g - b.g) < EPS &&
    Math.abs(a.b - b.b) < EPS &&
    Math.abs(a.a - b.a) < EPS
  );
}
