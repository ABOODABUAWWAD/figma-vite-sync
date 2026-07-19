/**
 * Extract design tokens from CSS custom properties.
 *
 * Recognized prefixes (docs/token-naming.md):
 *   --color-<path>                      -> color token `color.<path>`
 *   --spacing-<path> / --space-<path>   -> spacing token `spacing.<path>` (px-normalized)
 *   --typography-<group>-font-family / -font-size / -font-weight / -line-height
 *                                       -> composite typography token `typography.<group>`
 * Other custom properties are ignored (not token sources).
 */

import { ExtractError } from "./errors.js";
import { cssVarToSegments, segmentsToTokenName } from "./naming.js";
import { parseFontWeight, parseLength, parseLineHeight } from "./units.js";
import type { Token, TypographyToken } from "../types.js";

export interface CssVarDeclaration {
  /** Full property name including leading `--`. */
  name: string;
  value: string;
  /** Source file (for error messages). */
  file: string;
}

const COMMENT_RE = /\/\*[\s\S]*?\*\//g;
const DECL_RE = /(--[A-Za-z0-9_-]+)\s*:\s*([^;{}]+)/g;

/** Parse all custom-property declarations out of a CSS source text. */
export function parseCssVarDeclarations(cssText: string, file: string): CssVarDeclaration[] {
  const out: CssVarDeclaration[] = [];
  const stripped = cssText.replace(COMMENT_RE, "");
  for (const m of stripped.matchAll(DECL_RE)) {
    const name = m[1];
    const value = m[2];
    if (name !== undefined && value !== undefined) {
      out.push({ name, value: value.trim(), file });
    }
  }
  return out;
}

function assertResolvable(decl: CssVarDeclaration): void {
  if (decl.value.includes("var(") || decl.value.includes("calc(")) {
    throw new ExtractError(
      `Unparseable value for ${decl.name} in ${decl.file}: ${JSON.stringify(decl.value)}. var()/calc() references cannot be statically resolved.`,
    );
  }
  if (decl.value.length === 0) {
    throw new ExtractError(`Empty value for ${decl.name} in ${decl.file}.`);
  }
}

const TYPOGRAPHY_PROPS = ["font-family", "font-size", "font-weight", "line-height"] as const;
type TypographyProp = (typeof TYPOGRAPHY_PROPS)[number];

interface TypographyGroup {
  values: Partial<Record<TypographyProp, CssVarDeclaration>>;
}

function typographyProp(segments: string[]): { group: string[]; prop: TypographyProp } | null {
  // --typography-<group...>-<prop as two segments, e.g. font-size>
  if (segments.length < 4) return null;
  const prop = `${segments[segments.length - 2]}-${segments[segments.length - 1]}`;
  if (!(TYPOGRAPHY_PROPS as readonly string[]).includes(prop)) return null;
  return { group: segments.slice(1, -2), prop: prop as TypographyProp };
}

function buildTypographyToken(name: string, group: TypographyGroup): TypographyToken {
  for (const prop of TYPOGRAPHY_PROPS) {
    if (group.values[prop] === undefined) {
      throw new ExtractError(
        `Incomplete typography token "${name}": missing --typography-…-${prop}. All of ${TYPOGRAPHY_PROPS.map((p) => `-${p}`).join(", ")} are required.`,
      );
    }
  }
  const family = group.values["font-family"] as CssVarDeclaration;
  const size = group.values["font-size"] as CssVarDeclaration;
  const weight = group.values["font-weight"] as CssVarDeclaration;
  const lineHeight = group.values["line-height"] as CssVarDeclaration;
  const fontSizePx = parseLength(size.value, `${size.name} in ${size.file}`).px;
  return {
    name,
    type: "typography",
    value: {
      font_family: family.value.replace(/^["']|["']$/g, "").trim(),
      font_size: fontSizePx,
      font_weight: parseFontWeight(weight.value, `${weight.name} in ${weight.file}`),
      line_height: parseLineHeight(lineHeight.value, fontSizePx, `${lineHeight.name} in ${lineHeight.file}`),
    },
  };
}

/**
 * Turn parsed declarations into normalized tokens. Later declarations override
 * earlier ones for the same property name (cascade order = file order given).
 */
export function tokensFromCssVars(decls: readonly CssVarDeclaration[]): Token[] {
  // Cascade: last declaration of a property name wins.
  const byName = new Map<string, CssVarDeclaration>();
  for (const d of decls) byName.set(d.name, d);

  const tokens = new Map<string, Token>();
  const typographyGroups = new Map<string, TypographyGroup>();

  for (const decl of byName.values()) {
    const segments = cssVarToSegments(decl.name);
    const kind = segments[0];
    if (kind === "color") {
      assertResolvable(decl);
      if (segments.length < 2) {
        throw new ExtractError(`Color property ${decl.name} in ${decl.file} needs a name after the "color" prefix.`);
      }
      const name = segmentsToTokenName(segments);
      tokens.set(name, { name, type: "color", value: decl.value });
    } else if (kind === "spacing" || kind === "space") {
      assertResolvable(decl);
      if (segments.length < 2) {
        throw new ExtractError(`Spacing property ${decl.name} in ${decl.file} needs a name after the "${kind}" prefix.`);
      }
      const name = segmentsToTokenName(["spacing", ...segments.slice(1)]);
      const parsed = parseLength(decl.value, `${decl.name} in ${decl.file}`);
      tokens.set(name, { name, type: "spacing", value: parsed.px, unit: parsed.unit });
    } else if (kind === "typography") {
      assertResolvable(decl);
      const t = typographyProp(segments);
      if (t === null || t.group.length === 0) {
        throw new ExtractError(
          `Unrecognized typography property ${decl.name} in ${decl.file}: expected --typography-<group>-(${TYPOGRAPHY_PROPS.join("|")}).`,
        );
      }
      const name = segmentsToTokenName(["typography", ...t.group]);
      const group = typographyGroups.get(name) ?? { values: {} };
      group.values[t.prop] = decl;
      typographyGroups.set(name, group);
    }
    // Other prefixes: not token sources; ignored by design.
  }

  for (const [name, group] of typographyGroups) {
    tokens.set(name, buildTypographyToken(name, group));
  }
  return [...tokens.values()];
}
