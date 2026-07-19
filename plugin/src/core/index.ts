/**
 * Weavlon Sync plugin — pure core (WVL-40).
 *
 * Everything exported here is figma-free and unit-tested under vitest.
 * The thin adapter in plugin/src/main.ts snapshots Figma state, calls
 * planSync, and executes the returned ops.
 */

import type { DesignSyncArtifact } from "../../../src/types.js";
import { planLayout } from "./layoutPlan.js";
import { planTokens } from "./tokenPlan.js";
import type { ExistingLayoutState, ExistingTokenState, SyncPlan } from "./types.js";

export { colorsEqual, parseCssColor } from "./color.js";
export { fontWeightToStyle, tokenNameToFigmaName, tokenNameToVariableTarget } from "./names.js";
export { planLayout } from "./layoutPlan.js";
export { planTokens } from "./tokenPlan.js";
export type { TokenPlan } from "./tokenPlan.js";
export {
  emptyReport,
  isNoOp,
  layoutOpLabel,
  recordLayoutOp,
  recordTokenOp,
  tokenOpLabel,
} from "./report.js";
export type {
  DesiredNodeProps,
  ExistingLayoutNode,
  ExistingLayoutState,
  ExistingTextStyle,
  ExistingTokenState,
  LayoutOp,
  RGBA,
  SyncPlan,
  SyncReport,
  TokenOp,
  VariablePlanTarget,
} from "./types.js";

/** Full diff-before-write plan for a validated artifact. */
export function planSync(
  artifact: DesignSyncArtifact,
  tokenState: ExistingTokenState,
  layoutState: ExistingLayoutState,
): SyncPlan {
  const tokenPlan = planTokens(artifact.tokens, tokenState);
  const layoutOps = planLayout(artifact.layout, layoutState);
  return { tokenOps: tokenPlan.ops, layoutOps, planErrors: tokenPlan.errors };
}
