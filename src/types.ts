/**
 * Types for the versioned design-sync.json artifact (schema 1.x).
 *
 * This module is runtime-agnostic: it must stay importable by Node CLIs,
 * Vite builds, and the Figma plugin sandbox alike (no Node-only APIs).
 */

/** Current schema version emitted by producers. */
export const SCHEMA_VERSION = "1.0.0";

/** Major version this library understands. Artifacts with another major are rejected. */
export const SUPPORTED_SCHEMA_MAJOR = 1;

/** Provenance of the artifact: which repo state produced it. */
export interface ArtifactSource {
  /** Repository identifier, e.g. "ABOODABUAWWAD/figma-vite-sync". */
  repo: string;
  /** Full 40-char git commit SHA the artifact was generated from. */
  commit: string;
  /** ISO-8601 timestamp of generation, e.g. "2026-07-19T12:00:00Z". */
  generated_at: string;
}

export type TokenType = "color" | "spacing" | "typography";

interface TokenBase {
  /** Stable, unique token name, e.g. "color.brand.primary". */
  name: string;
  type: TokenType;
}

export interface ColorToken extends TokenBase {
  type: "color";
  /** CSS color string, e.g. "#0f62fe" or "rgba(0,0,0,0.5)". */
  value: string;
}

export interface SpacingToken extends TokenBase {
  type: "spacing";
  /** Spacing in CSS pixels. */
  value: number;
  /** Original unit in the source, e.g. "px" | "rem". */
  unit: string;
}

export interface TypographyToken extends TokenBase {
  type: "typography";
  /** Composite typography value. */
  value: {
    font_family: string;
    font_size: number;
    font_weight: number;
    line_height: number;
  };
}

export type Token = ColorToken | SpacingToken | TypographyToken;

export type LayoutNodeType = "frame" | "component" | "text";

/** One node in the layout tree. Ids are stable across runs (diff/idempotency key). */
export interface LayoutNode {
  /** Stable id, unique within the artifact; stored in Figma pluginData on apply. */
  id: string;
  /** Human-readable node name shown in Figma layers. */
  name: string;
  type: LayoutNodeType;
  /** Size in CSS pixels. */
  size: { w: number; h: number };
  /** Position in CSS pixels, relative to the parent node. */
  position: { x: number; y: number };
  children: LayoutNode[];
}

/** The full design-sync.json artifact. */
export interface DesignSyncArtifact {
  /** Semver of the schema, e.g. "1.0.0". */
  schema_version: string;
  source: ArtifactSource;
  /**
   * Lowercase hex sha256 over the canonicalized artifact payload
   * (the artifact object minus this field, canonical JSON form).
   */
  content_hash: string;
  tokens: Token[];
  /** Root of the layout tree. */
  layout: LayoutNode;
}

/** Machine-readable error categories; messages stay human-readable. */
export type ValidationErrorCode =
  | "unsupported_schema_version"
  | "missing_required_field"
  | "invalid_field"
  | "content_hash_mismatch"
  | "not_an_object";

export interface ValidationError {
  code: ValidationErrorCode;
  /** JSON path to the offending location, e.g. "tokens[2].value". */
  path: string;
  /** Human-readable explanation of what is wrong and what was expected. */
  message: string;
}

export type ValidationResult =
  | { ok: true; artifact: DesignSyncArtifact }
  | { ok: false; errors: ValidationError[] };

/** Injectable hasher: UTF-8 bytes in, lowercase hex sha256 out. */
export type Sha256Hex = (bytes: Uint8Array) => string;
