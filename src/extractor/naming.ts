/**
 * Token naming convention (see docs/token-naming.md).
 *
 * Artifact token names are dot-namespaced (`color.brand.primary`); the Figma
 * variable/style name is the same path with `/` separators
 * (`color/brand/primary`). CSS custom property names map by treating every
 * hyphen as a namespace separator.
 */

import { ExtractError } from "./errors.js";

/** A name segment: non-empty, no dots/slashes (they are separators). */
const SEGMENT_RE = /^[^./\s]+$/;

/** Join validated segments into a dot-namespaced artifact token name. */
export function segmentsToTokenName(segments: readonly string[]): string {
  if (segments.length === 0) {
    throw new ExtractError("Token name must have at least one segment.");
  }
  for (const s of segments) {
    if (!SEGMENT_RE.test(s)) {
      throw new ExtractError(
        `Invalid token name segment ${JSON.stringify(s)} in [${segments.join(", ")}]: segments must be non-empty and contain no ".", "/" or whitespace.`,
      );
    }
  }
  return segments.join(".");
}

/**
 * Map an artifact token name to its Figma variable/style name:
 * `color.brand.primary` -> `color/brand/primary`.
 */
export function tokenNameToFigmaName(tokenName: string): string {
  return tokenName.split(".").join("/");
}

/**
 * Split a CSS custom property name into segments:
 * `--color-brand-primary` -> ["color", "brand", "primary"].
 * Every hyphen is a namespace separator (documented convention).
 */
export function cssVarToSegments(varName: string): string[] {
  const bare = varName.startsWith("--") ? varName.slice(2) : varName;
  const segments = bare.split("-").filter((s) => s.length > 0);
  if (segments.length === 0) {
    throw new ExtractError(`Cannot derive a token name from CSS custom property "${varName}".`);
  }
  return segments;
}
