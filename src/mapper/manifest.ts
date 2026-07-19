/**
 * Layout manifest — the declarative input of the layout-mapper CLI (WVL-39).
 *
 * The manifest describes a Vite app's rendered component tree (nesting,
 * sizing, position) as plain JSON so mapping is deterministic and testable
 * without a browser. Format documented in docs/layout-ids.md.
 */

export interface ManifestComponentRef {
  /** Repo-relative source file, e.g. "src/App.tsx". */
  file: string;
  /** Exported component name, e.g. "App" or "default". */
  export: string;
}

export interface ManifestNode {
  /** Human-readable node name (becomes the Figma layer name). */
  name: string;
  /** Node kind; defaults to "frame" when omitted. */
  type?: "frame" | "component" | "text";
  /** Optional explicit stable key — makes the node's id survive its own rename. */
  key?: string;
  /** Optional component provenance (file + export). */
  component?: ManifestComponentRef;
  /** Rendered size in CSS px. */
  size: { w: number; h: number };
  /** Position in CSS px relative to the parent; defaults to { x: 0, y: 0 }. */
  position?: { x: number; y: number };
  children?: ManifestNode[];
}

export interface LayoutManifest {
  /** Manifest format version; only 1 is supported. */
  version: 1;
  root: ManifestNode;
}

export type ManifestParseResult =
  | { ok: true; manifest: LayoutManifest }
  | { ok: false; errors: string[] };

/** Matches the shared validator's depth cap so we fail with a friendly message first. */
export const MAX_DEPTH = 100;

const NODE_TYPES = ["frame", "component", "text"] as const;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function checkFiniteNumber(errors: string[], v: unknown, path: string): v is number {
  if (typeof v !== "number" || !Number.isFinite(v)) {
    errors.push(`${path}: expected a finite number, got ${JSON.stringify(v)}.`);
    return false;
  }
  return true;
}

function checkNonEmptyString(errors: string[], v: unknown, path: string): v is string {
  if (typeof v !== "string" || v.length === 0) {
    errors.push(`${path}: expected a non-empty string, got ${JSON.stringify(v)}.`);
    return false;
  }
  return true;
}

function checkNode(errors: string[], node: unknown, path: string, depth: number): void {
  if (depth > MAX_DEPTH) {
    errors.push(`${path}: layout tree exceeds the maximum supported depth of ${MAX_DEPTH}.`);
    return;
  }
  if (!isObject(node)) {
    errors.push(`${path}: expected a node object, got ${JSON.stringify(node)}.`);
    return;
  }

  checkNonEmptyString(errors, node["name"], `${path}.name`);

  const type = node["type"];
  if (type !== undefined && !(NODE_TYPES as readonly string[]).includes(type as string)) {
    errors.push(`${path}.type: expected one of ${NODE_TYPES.join(" | ")}, got ${JSON.stringify(type)}.`);
  }

  const key = node["key"];
  if (key !== undefined) checkNonEmptyString(errors, key, `${path}.key`);

  const component = node["component"];
  if (component !== undefined) {
    if (!isObject(component)) {
      errors.push(`${path}.component: expected an object with "file" and "export".`);
    } else {
      checkNonEmptyString(errors, component["file"], `${path}.component.file`);
      checkNonEmptyString(errors, component["export"], `${path}.component.export`);
    }
  }

  const size = node["size"];
  if (!isObject(size)) {
    errors.push(`${path}.size: expected an object { w, h } in CSS px.`);
  } else {
    checkFiniteNumber(errors, size["w"], `${path}.size.w`);
    checkFiniteNumber(errors, size["h"], `${path}.size.h`);
  }

  const position = node["position"];
  if (position !== undefined) {
    if (!isObject(position)) {
      errors.push(`${path}.position: expected an object { x, y } in CSS px.`);
    } else {
      checkFiniteNumber(errors, position["x"], `${path}.position.x`);
      checkFiniteNumber(errors, position["y"], `${path}.position.y`);
    }
  }

  const children = node["children"];
  if (children === undefined) return;
  if (!Array.isArray(children)) {
    errors.push(`${path}.children: expected an array of nodes.`);
    return;
  }
  const seenKeys = new Set<string>();
  children.forEach((child, i) => {
    if (isObject(child) && typeof child["key"] === "string") {
      const k = child["key"];
      if (seenKeys.has(k)) {
        errors.push(`${path}.children[${i}].key: duplicate key "${k}" among siblings — sibling keys must be unique.`);
      }
      seenKeys.add(k);
    }
    checkNode(errors, child, `${path}.children[${i}]`, depth + 1);
  });
}

/**
 * Validate a parsed layout manifest. Collects every problem in one pass and
 * reports human-readable messages with JSON paths.
 */
export function parseManifest(json: unknown): ManifestParseResult {
  if (!isObject(json)) {
    return { ok: false, errors: ["Manifest must be a JSON object (see docs/layout-ids.md for the format)."] };
  }
  const errors: string[] = [];
  if (json["version"] !== 1) {
    errors.push(`version: expected the number 1, got ${JSON.stringify(json["version"])}.`);
  }
  if (json["root"] === undefined) {
    errors.push('root: missing — the manifest needs a root node describing the app frame.');
  } else {
    checkNode(errors, json["root"], "root", 0);
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, manifest: json as unknown as LayoutManifest };
}
