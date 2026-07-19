/**
 * Token-name mapping per docs/token-naming.md: artifact names are
 * dot-namespaced ("color.brand.primary"); Figma variable/style names use
 * slashes ("color/brand/primary"). The first segment doubles as the
 * variable-collection / style-folder name.
 */

import type { VariablePlanTarget } from "./types.js";

/** "color.brand.primary" -> "color/brand/primary". */
export function tokenNameToFigmaName(name: string): string {
  return name.split(".").join("/");
}

/** Split a token name into collection (first segment) + variable name. */
export function tokenNameToVariableTarget(name: string): VariablePlanTarget {
  const segments = name.split(".");
  const collection = segments[0] ?? name;
  const variable = segments.length > 1 ? segments.slice(1).join("/") : name;
  return { collection, variable, full: tokenNameToFigmaName(name) };
}

/**
 * Numeric CSS font-weight -> Figma font style name (typical family
 * style naming, e.g. Inter). Nearest defined weight wins.
 */
const WEIGHT_STYLES: ReadonlyArray<readonly [number, string]> = [
  [100, "Thin"],
  [200, "Extra Light"],
  [300, "Light"],
  [400, "Regular"],
  [500, "Medium"],
  [600, "Semi Bold"],
  [700, "Bold"],
  [800, "Extra Bold"],
  [900, "Black"],
];

export function fontWeightToStyle(weight: number): string {
  let best: readonly [number, string] = WEIGHT_STYLES[3]!;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const entry of WEIGHT_STYLES) {
    const dist = Math.abs(entry[0] - weight);
    if (dist < bestDist) {
      bestDist = dist;
      best = entry;
    }
  }
  return best[1];
}
