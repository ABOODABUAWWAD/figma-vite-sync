/// <reference types="node" />
/**
 * Extract design tokens from a Tailwind config's `theme` section.
 *
 * The config is loaded via a controlled Node ESM import of the config module
 * (`import(pathToFileURL(configPath))`) — the same trust level as running the
 * repo's own build. No shell execution is involved. See docs/token-naming.md
 * for the mapping rules.
 */

import { pathToFileURL } from "node:url";
import { ExtractError } from "./errors.js";
import { segmentsToTokenName } from "./naming.js";
import { parseFontFamily, parseFontWeight, parseLength, parseLineHeight } from "./units.js";
import type { Token, TypographyToken } from "../types.js";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Load a Tailwind config module and return its `theme` object ({} if absent). */
export async function loadTailwindTheme(configPath: string): Promise<Record<string, unknown>> {
  let mod: unknown;
  try {
    mod = await import(pathToFileURL(configPath).href);
  } catch (err) {
    throw new ExtractError(
      `Failed to load Tailwind config ${configPath}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const config = isRecord(mod) && "default" in mod ? (mod as Record<string, unknown>)["default"] : mod;
  if (!isRecord(config)) {
    throw new ExtractError(`Tailwind config ${configPath} does not export a config object.`);
  }
  const theme = config["theme"];
  if (theme === undefined) return {};
  if (!isRecord(theme)) {
    throw new ExtractError(`Tailwind config ${configPath}: "theme" must be an object.`);
  }
  return theme;
}

/** theme.<key> deep-merged with theme.extend.<key> (extend wins). */
function themeSection(theme: Record<string, unknown>, key: string): unknown {
  const base = theme[key];
  const extend = isRecord(theme["extend"]) ? theme["extend"][key] : undefined;
  if (extend === undefined) return base;
  if (isRecord(base) && isRecord(extend)) return deepMerge(base, extend);
  return extend;
}

function deepMerge(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const prev = out[k];
    out[k] = isRecord(prev) && isRecord(v) ? deepMerge(prev, v) : v;
  }
  return out;
}

/** Flatten nested color objects; a "DEFAULT" key drops its segment. */
function collectColors(node: unknown, segments: string[], out: Token[], context: string): void {
  if (typeof node === "string") {
    if (segments.length === 0) return;
    const name = segmentsToTokenName(["color", ...segments]);
    out.push({ name, type: "color", value: node });
    return;
  }
  if (isRecord(node)) {
    for (const [key, value] of Object.entries(node)) {
      const next = key === "DEFAULT" ? segments : [...segments, key];
      collectColors(value, next, out, `${context}.${key}`);
    }
    return;
  }
  throw new ExtractError(`Unparseable Tailwind color at ${context}: expected a string or nested object.`);
}

function collectSpacing(section: unknown, out: Token[], context: string): void {
  if (section === undefined) return;
  if (!isRecord(section)) throw new ExtractError(`Unparseable Tailwind ${context}: expected an object.`);
  for (const [key, value] of Object.entries(section)) {
    if (typeof value !== "string" && typeof value !== "number") {
      throw new ExtractError(`Unparseable Tailwind ${context}.${key}: expected a string or number length.`);
    }
    const parsed = parseLength(value, `${context}.${key}`);
    const name = segmentsToTokenName(["spacing", key]);
    out.push({ name, type: "spacing", value: parsed.px, unit: parsed.unit });
  }
}

/** Resolve the default font family: fontFamily.sans, else fontFamily.DEFAULT, else first key (sorted). */
function defaultFontFamily(theme: Record<string, unknown>): string | undefined {
  const section = themeSection(theme, "fontFamily");
  if (!isRecord(section)) return undefined;
  const candidate =
    section["sans"] ?? section["DEFAULT"] ?? section[Object.keys(section).sort()[0] ?? ""];
  if (candidate === undefined) return undefined;
  return parseFontFamily(candidate, "theme.fontFamily");
}

/**
 * Compose typography tokens from theme.fontSize entries. Only entries with an
 * explicit line-height (tuple or options-object form) are emitted; fontWeight
 * defaults to 400 when omitted (documented). Skipped silently otherwise —
 * a bare fontSize is not a complete typography composite.
 */
function collectTypography(theme: Record<string, unknown>, out: Token[]): void {
  const section = themeSection(theme, "fontSize");
  if (section === undefined) return;
  if (!isRecord(section)) throw new ExtractError("Unparseable Tailwind theme.fontSize: expected an object.");
  const family = defaultFontFamily(theme);
  if (family === undefined) return; // no resolvable font family -> no composites (documented)

  for (const [key, entry] of Object.entries(section)) {
    const context = `theme.fontSize.${key}`;
    let sizeRaw: unknown;
    let lineHeightRaw: unknown;
    let weightRaw: unknown;
    if (Array.isArray(entry)) {
      sizeRaw = entry[0];
      const second = entry[1];
      if (isRecord(second)) {
        lineHeightRaw = second["lineHeight"];
        weightRaw = second["fontWeight"];
      } else {
        lineHeightRaw = second;
      }
    } else {
      continue; // bare size string: incomplete composite, skip
    }
    if (lineHeightRaw === undefined) continue;
    if (typeof sizeRaw !== "string" && typeof sizeRaw !== "number") {
      throw new ExtractError(`Unparseable ${context}: font size must be a string or number.`);
    }
    if (typeof lineHeightRaw !== "string" && typeof lineHeightRaw !== "number") {
      throw new ExtractError(`Unparseable ${context}: line height must be a string or number.`);
    }
    const fontSizePx = parseLength(sizeRaw, `${context} size`).px;
    const token: TypographyToken = {
      name: segmentsToTokenName(["typography", key]),
      type: "typography",
      value: {
        font_family: family,
        font_size: fontSizePx,
        font_weight:
          weightRaw === undefined ? 400 : parseFontWeight(weightRaw as string | number, `${context} weight`),
        line_height: parseLineHeight(lineHeightRaw, fontSizePx, `${context} line height`),
      },
    };
    out.push(token);
  }
}

/** Extract all supported tokens from a Tailwind theme object. */
export function tokensFromTailwindTheme(theme: Record<string, unknown>): Token[] {
  const out: Token[] = [];
  const colors = themeSection(theme, "colors");
  if (colors !== undefined) {
    if (!isRecord(colors)) throw new ExtractError("Unparseable Tailwind theme.colors: expected an object.");
    collectColors(colors, [], out, "theme.colors");
  }
  collectSpacing(themeSection(theme, "spacing"), out, "theme.spacing");
  collectTypography(theme, out);
  return out;
}
