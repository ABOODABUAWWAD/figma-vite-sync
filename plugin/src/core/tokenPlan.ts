/**
 * Diff-before-write token planning (WVL-40, pure).
 *
 * Compares the artifact's tokens against a snapshot of existing
 * Weavlon-managed Figma variables/styles and emits the minimal set of
 * create/update ops; unchanged tokens become skips. Zero-diff artifact
 * => zero mutating ops (idempotency).
 */

import type { Token } from "../../../src/types.js";
import { colorsEqual, parseCssColor } from "./color.js";
import { fontWeightToStyle, tokenNameToFigmaName, tokenNameToVariableTarget } from "./names.js";
import type { ExistingTextStyle, ExistingTokenState, TokenOp } from "./types.js";

const FLOAT_EPS = 1e-4;

export interface TokenPlan {
  ops: TokenOp[];
  /** Plan-time errors (e.g. unparseable color); the token is not applied. */
  errors: string[];
}

function textStylesEqual(a: ExistingTextStyle, b: ExistingTextStyle): boolean {
  return (
    a.fontFamily === b.fontFamily &&
    a.fontStyle === b.fontStyle &&
    Math.abs(a.fontSize - b.fontSize) < FLOAT_EPS &&
    Math.abs(a.lineHeightPx - b.lineHeightPx) < FLOAT_EPS
  );
}

export function planTokens(tokens: Token[], existing: ExistingTokenState): TokenPlan {
  const ops: TokenOp[] = [];
  const errors: string[] = [];

  for (const token of tokens) {
    if (token.type === "color") {
      const target = tokenNameToVariableTarget(token.name);
      const value = parseCssColor(token.value);
      if (value === null) {
        errors.push(
          `Token "${token.name}": unsupported color value ${JSON.stringify(token.value)} — expected hex or rgb()/rgba().`,
        );
        continue;
      }
      const current = existing.colorVariables[target.full];
      if (current === undefined) {
        ops.push({ kind: "create-color-variable", target, value });
      } else if (!colorsEqual(current, value)) {
        ops.push({ kind: "update-color-variable", target, value });
      } else {
        ops.push({ kind: "skip-token", label: `variable ${target.full}` });
      }
    } else if (token.type === "spacing") {
      const target = tokenNameToVariableTarget(token.name);
      const current = existing.floatVariables[target.full];
      if (current === undefined) {
        ops.push({ kind: "create-float-variable", target, value: token.value });
      } else if (Math.abs(current - token.value) >= FLOAT_EPS) {
        ops.push({ kind: "update-float-variable", target, value: token.value });
      } else {
        ops.push({ kind: "skip-token", label: `variable ${target.full}` });
      }
    } else {
      const name = tokenNameToFigmaName(token.name);
      const desired: ExistingTextStyle = {
        fontFamily: token.value.font_family,
        fontStyle: fontWeightToStyle(token.value.font_weight),
        fontSize: token.value.font_size,
        lineHeightPx: token.value.line_height,
      };
      const current = existing.textStyles[name];
      if (current === undefined) {
        ops.push({ kind: "create-text-style", name, style: desired });
      } else if (!textStylesEqual(current, desired)) {
        ops.push({ kind: "update-text-style", name, style: desired });
      } else {
        ops.push({ kind: "skip-token", label: `text style ${name}` });
      }
    }
  }

  return { ops, errors };
}
