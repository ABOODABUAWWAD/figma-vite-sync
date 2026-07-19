/**
 * Pure core types for the Weavlon Sync plugin (WVL-40).
 *
 * Nothing in plugin/src/core may reference the `figma` global or any
 * Figma type — this keeps diff/plan logic unit-testable under vitest.
 */

import type { LayoutNodeType, Token } from "../../../src/types.js";

/** Normalized color, all channels 0..1 (Figma convention). */
export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Snapshot of an existing local text style (already Weavlon-named). */
export interface ExistingTextStyle {
  fontFamily: string;
  fontStyle: string;
  fontSize: number;
  lineHeightPx: number;
}

/**
 * Snapshot of Weavlon-managed Figma state, read by the adapter before
 * planning. Keys are Figma slash-names, e.g. "color/brand/primary".
 */
export interface ExistingTokenState {
  colorVariables: Record<string, RGBA>;
  floatVariables: Record<string, number>;
  textStyles: Record<string, ExistingTextStyle>;
}

/** Snapshot of one managed node on the dedicated sync page. */
export interface ExistingLayoutNode {
  /** Stable artifact id (from pluginData "weavlonId"). */
  id: string;
  name: string;
  /** null = direct child of the sync page. */
  parentId: string | null;
  /** Index among managed siblings under the same parent. */
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ExistingLayoutState = Record<string, ExistingLayoutNode>;

// --- Planned operations (adapter executes these against the Figma API) ---

export interface VariablePlanTarget {
  /** Collection name: first token segment ("color" | "spacing"). */
  collection: string;
  /** Variable name inside the collection, slash-joined remainder. */
  variable: string;
  /** Full display name for reports, e.g. "color/brand/primary". */
  full: string;
}

export type TokenOp =
  | { kind: "create-color-variable"; target: VariablePlanTarget; value: RGBA }
  | { kind: "update-color-variable"; target: VariablePlanTarget; value: RGBA }
  | { kind: "create-float-variable"; target: VariablePlanTarget; value: number }
  | { kind: "update-float-variable"; target: VariablePlanTarget; value: number }
  | { kind: "create-text-style"; name: string; style: ExistingTextStyle }
  | { kind: "update-text-style"; name: string; style: ExistingTextStyle }
  | { kind: "skip-token"; label: string };

export interface DesiredNodeProps {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LayoutOp =
  | {
      kind: "create-node";
      id: string;
      parentId: string | null;
      index: number;
      artifactType: LayoutNodeType;
      props: DesiredNodeProps;
    }
  | {
      kind: "update-node";
      id: string;
      /** Only the fields that differ. */
      changes: Partial<DesiredNodeProps> & { parentId?: string | null; index?: number };
      label: string;
    }
  | { kind: "skip-node"; id: string; label: string }
  | { kind: "delete-node"; id: string; label: string };

/** Per-run report shown in the plugin UI. */
export interface SyncReport {
  created: string[];
  updated: string[];
  skipped: string[];
  deleted: string[];
  errors: string[];
}

export interface SyncPlan {
  tokenOps: TokenOp[];
  layoutOps: LayoutOp[];
  /** Plan-time problems (e.g. unparseable color). Never applied. */
  planErrors: string[];
}

export type { Token, LayoutNodeType };
