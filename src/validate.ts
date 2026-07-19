/**
 * Shared validation for design-sync.json artifacts (schema 1.x).
 *
 * Runtime-agnostic: importable by Node CLIs, the CI step, and the Figma
 * plugin build. The core path uses no Node-only APIs; sha256 defaults to
 * the bundled pure-JS implementation and can be swapped via options.
 */

import { canonicalize } from "./canonicalize.js";
import { sha256Hex, utf8Encode } from "./sha256.js";
import type {
  DesignSyncArtifact,
  LayoutNode,
  Sha256Hex,
  ValidationError,
  ValidationResult,
} from "./types.js";
import { SUPPORTED_SCHEMA_MAJOR } from "./types.js";

export interface ValidateOptions {
  /** Override the default pure-JS sha256 (bytes -> lowercase hex). */
  hasher?: Sha256Hex;
}

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const GIT_SHA_RE = /^[0-9a-f]{40}$/;
const TOKEN_TYPES = ["color", "spacing", "typography"] as const;
const NODE_TYPES = ["frame", "component", "text"] as const;

class Errors {
  readonly list: ValidationError[] = [];

  missing(path: string, what: string): void {
    this.list.push({
      code: "missing_required_field",
      path,
      message: `Missing required field: ${path} — ${what}.`,
    });
  }

  invalid(path: string, message: string): void {
    this.list.push({ code: "invalid_field", path, message });
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function requireString(e: Errors, obj: Record<string, unknown>, key: string, path: string, what: string): string | undefined {
  const v = obj[key];
  if (v === undefined) {
    e.missing(path, what);
    return undefined;
  }
  if (typeof v !== "string" || v.length === 0) {
    e.invalid(path, `Expected ${path} to be a non-empty string (${what}).`);
    return undefined;
  }
  return v;
}

function requireNumber(e: Errors, obj: Record<string, unknown>, key: string, path: string, what: string): number | undefined {
  const v = obj[key];
  if (v === undefined) {
    e.missing(path, what);
    return undefined;
  }
  if (typeof v !== "number" || !Number.isFinite(v)) {
    e.invalid(path, `Expected ${path} to be a finite number (${what}).`);
    return undefined;
  }
  return v;
}

function validateXY(e: Errors, parent: Record<string, unknown>, key: string, path: string, a: string, b: string): void {
  const v = parent[key];
  if (v === undefined) {
    e.missing(path, `object with numeric "${a}" and "${b}"`);
    return;
  }
  if (!isObject(v)) {
    e.invalid(path, `Expected ${path} to be an object with numeric "${a}" and "${b}".`);
    return;
  }
  requireNumber(e, v, a, `${path}.${a}`, "numeric value in CSS px");
  requireNumber(e, v, b, `${path}.${b}`, "numeric value in CSS px");
}

function validateSource(e: Errors, root: Record<string, unknown>): void {
  const src = root["source"];
  if (src === undefined) {
    e.missing("source", "artifact provenance (repo, commit, generated_at)");
    return;
  }
  if (!isObject(src)) {
    e.invalid("source", "Expected source to be an object with repo, commit, and generated_at.");
    return;
  }
  requireString(e, src, "repo", "source.repo", 'repository identifier such as "owner/name"');
  const commit = requireString(e, src, "commit", "source.commit", "full 40-character git commit SHA");
  if (commit !== undefined && !GIT_SHA_RE.test(commit)) {
    e.invalid("source.commit", `Expected source.commit to be a full 40-character lowercase hex git SHA, got "${commit}".`);
  }
  requireString(e, src, "generated_at", "source.generated_at", "ISO-8601 generation timestamp");
}

function validateToken(e: Errors, token: unknown, path: string): void {
  if (!isObject(token)) {
    e.invalid(path, `Expected ${path} to be a token object.`);
    return;
  }
  requireString(e, token, "name", `${path}.name`, "stable unique token name");
  const type = token["type"];
  if (type === undefined) {
    e.missing(`${path}.type`, `one of ${TOKEN_TYPES.join(" | ")}`);
    return;
  }
  if (typeof type !== "string" || !(TOKEN_TYPES as readonly string[]).includes(type)) {
    e.invalid(`${path}.type`, `Expected ${path}.type to be one of ${TOKEN_TYPES.join(" | ")}, got ${JSON.stringify(type)}.`);
    return;
  }
  if (type === "color") {
    requireString(e, token, "value", `${path}.value`, "CSS color string");
  } else if (type === "spacing") {
    requireNumber(e, token, "value", `${path}.value`, "spacing in CSS px");
    requireString(e, token, "unit", `${path}.unit`, 'source unit such as "px" or "rem"');
  } else {
    const v = token["value"];
    if (v === undefined) {
      e.missing(`${path}.value`, "typography object (font_family, font_size, font_weight, line_height)");
      return;
    }
    if (!isObject(v)) {
      e.invalid(`${path}.value`, `Expected ${path}.value to be a typography object.`);
      return;
    }
    requireString(e, v, "font_family", `${path}.value.font_family`, "font family name");
    requireNumber(e, v, "font_size", `${path}.value.font_size`, "font size in CSS px");
    requireNumber(e, v, "font_weight", `${path}.value.font_weight`, "numeric font weight (100–900)");
    requireNumber(e, v, "line_height", `${path}.value.line_height`, "line height in CSS px");
  }
}

function validateLayoutNode(e: Errors, node: unknown, path: string, seenIds: Set<string>, depth: number): void {
  if (depth > 100) {
    e.invalid(path, `Layout tree exceeds the maximum supported depth of 100 at ${path}.`);
    return;
  }
  if (!isObject(node)) {
    e.invalid(path, `Expected ${path} to be a layout node object.`);
    return;
  }
  const id = requireString(e, node, "id", `${path}.id`, "stable node id, unique within the artifact");
  if (id !== undefined) {
    if (seenIds.has(id)) {
      e.invalid(`${path}.id`, `Duplicate layout node id "${id}" — ids must be unique within the artifact.`);
    }
    seenIds.add(id);
  }
  requireString(e, node, "name", `${path}.name`, "human-readable node name");
  const type = node["type"];
  if (type === undefined) {
    e.missing(`${path}.type`, `one of ${NODE_TYPES.join(" | ")}`);
  } else if (typeof type !== "string" || !(NODE_TYPES as readonly string[]).includes(type)) {
    e.invalid(`${path}.type`, `Expected ${path}.type to be one of ${NODE_TYPES.join(" | ")}, got ${JSON.stringify(type)}.`);
  }
  validateXY(e, node, "size", `${path}.size`, "w", "h");
  validateXY(e, node, "position", `${path}.position`, "x", "y");
  const children = node["children"];
  if (children === undefined) {
    e.missing(`${path}.children`, "array of child layout nodes (may be empty)");
  } else if (!Array.isArray(children)) {
    e.invalid(`${path}.children`, `Expected ${path}.children to be an array of layout nodes.`);
  } else {
    children.forEach((child, i) => validateLayoutNode(e, child, `${path}.children[${i}]`, seenIds, depth + 1));
  }
}

/**
 * Compute the canonical content hash of an artifact: sha256 (lowercase hex)
 * over the canonical JSON of the artifact object with `content_hash` removed.
 * Producers use this to stamp artifacts; validation uses it to verify them.
 */
export function computeContentHash(artifact: Record<string, unknown>, hasher: Sha256Hex = sha256Hex): string {
  const payload: Record<string, unknown> = {};
  for (const k of Object.keys(artifact)) {
    if (k !== "content_hash") payload[k] = artifact[k];
  }
  return hasher(utf8Encode(canonicalize(payload)));
}

/**
 * Validate a parsed design-sync.json artifact.
 *
 * Order of checks:
 *  1. schema_version — an unsupported version fails immediately (we cannot
 *     meaningfully validate an unknown schema shape);
 *  2. structure — all missing/invalid fields are collected in one pass;
 *  3. content_hash — verified only once the structure is sound.
 */
export function validateArtifact(json: unknown, options: ValidateOptions = {}): ValidationResult {
  const e = new Errors();

  if (!isObject(json)) {
    return {
      ok: false,
      errors: [{
        code: "not_an_object",
        path: "",
        message: "Artifact must be a JSON object (got " + (json === null ? "null" : Array.isArray(json) ? "an array" : typeof json) + ").",
      }],
    };
  }

  // 1. Schema version gate.
  const version = json["schema_version"];
  if (version === undefined) {
    e.missing("schema_version", 'semver string such as "1.0.0"');
    return { ok: false, errors: e.list };
  }
  const m = typeof version === "string" ? SEMVER_RE.exec(version) : null;
  if (m === null) {
    return {
      ok: false,
      errors: [{
        code: "unsupported_schema_version",
        path: "schema_version",
        message: `Unsupported schema_version ${JSON.stringify(version)}: expected a semver string like "1.0.0".`,
      }],
    };
  }
  const major = Number(m[1]);
  if (major !== SUPPORTED_SCHEMA_MAJOR) {
    return {
      ok: false,
      errors: [{
        code: "unsupported_schema_version",
        path: "schema_version",
        message: `Unsupported schema_version "${version}": this library supports major version ${SUPPORTED_SCHEMA_MAJOR}.x only. Update the tool that produced or consumes this artifact.`,
      }],
    };
  }

  // 2. Structure.
  validateSource(e, json);
  const hash = requireString(e, json, "content_hash", "content_hash", "lowercase hex sha256 of the canonicalized payload");
  if (hash !== undefined && !SHA256_RE.test(hash)) {
    e.invalid("content_hash", `Expected content_hash to be a 64-character lowercase hex sha256, got "${hash}".`);
  }
  const tokens = json["tokens"];
  if (tokens === undefined) {
    e.missing("tokens", "array of design tokens (may be empty)");
  } else if (!Array.isArray(tokens)) {
    e.invalid("tokens", "Expected tokens to be an array of token objects.");
  } else {
    tokens.forEach((t, i) => validateToken(e, t, `tokens[${i}]`));
  }
  const layout = json["layout"];
  if (layout === undefined) {
    e.missing("layout", "root layout node of the frame tree");
  } else {
    validateLayoutNode(e, layout, "layout", new Set<string>(), 0);
  }

  if (e.list.length > 0) return { ok: false, errors: e.list };

  // 3. Content hash (structure is sound; hash is a well-formed sha256 string).
  const expected = computeContentHash(json, options.hasher ?? sha256Hex);
  if (expected !== hash) {
    return {
      ok: false,
      errors: [{
        code: "content_hash_mismatch",
        path: "content_hash",
        message: `Content hash mismatch: artifact declares ${String(hash)} but the canonicalized payload hashes to ${expected}. The artifact was corrupted or modified after generation — regenerate it; do not apply it to the Figma file.`,
      }],
    };
  }

  return { ok: true, artifact: json as unknown as DesignSyncArtifact };
}

export type { LayoutNode };
