/**
 * Manifest -> design-sync artifact mapping (WVL-39).
 *
 * Pure and deterministic: same manifest + same source metadata => byte-identical
 * artifact. Stable node ids come from src/mapper/ids.ts (docs/layout-ids.md).
 * The token story (WVL-38) owns token extraction; this module passes tokens
 * through unchanged so extractor output can be composed in.
 */

import { computeContentHash } from "../validate.js";
import { SCHEMA_VERSION } from "../types.js";
import type { DesignSyncArtifact, LayoutNode, Sha256Hex, Token } from "../types.js";
import { idForPath, joinPath, pathSegment } from "./ids.js";
import type { LayoutManifest, ManifestNode } from "./manifest.js";

/** Thrown for mapping problems (e.g. an id collision); message is human-readable. */
export class MapError extends Error {}

function mapNode(
  node: ManifestNode,
  parentPath: string,
  index: number,
  isRoot: boolean,
  seenIds: Map<string, string>,
): LayoutNode {
  const path = joinPath(
    parentPath,
    pathSegment({
      name: node.name,
      key: node.key,
      component: node.component,
      index,
      isRoot,
    }),
  );
  const id = idForPath(path);
  const existing = seenIds.get(id);
  if (existing !== undefined) {
    throw new MapError(
      `Stable-id collision: paths "${existing}" and "${path}" both map to id "${id}". ` +
        `Give one of these nodes an explicit "key" to disambiguate (see docs/layout-ids.md).`,
    );
  }
  seenIds.set(id, path);

  return {
    id,
    name: node.name,
    type: node.type ?? "frame",
    size: { w: node.size.w, h: node.size.h },
    position: { x: node.position?.x ?? 0, y: node.position?.y ?? 0 },
    children: (node.children ?? []).map((child, i) => mapNode(child, path, i, false, seenIds)),
  };
}

/** Map a validated manifest to the artifact's layout tree. */
export function mapLayout(manifest: LayoutManifest): LayoutNode {
  return mapNode(manifest.root, "", 0, true, new Map());
}

export interface BuildArtifactOptions {
  manifest: LayoutManifest;
  /** Tokens to pass through (from the WVL-38 extractor); defaults to []. */
  tokens?: Token[];
  /** Repository identifier, e.g. "owner/name". */
  repo: string;
  /** Full 40-char git commit SHA (injectable for test determinism). */
  commit: string;
  /** ISO-8601 generation timestamp (injectable for test determinism). */
  generatedAt: string;
  /** Optional sha256 override (defaults to the shared pure-JS hasher). */
  hasher?: Sha256Hex;
}

/**
 * Build a complete, hash-stamped design-sync artifact from a manifest.
 * The caller is expected to run `validateArtifact` on the result before
 * writing anything to disk (the CLI does).
 */
export function buildArtifact(options: BuildArtifactOptions): DesignSyncArtifact {
  const layout = mapLayout(options.manifest);
  const unstamped = {
    schema_version: SCHEMA_VERSION,
    source: {
      repo: options.repo,
      commit: options.commit,
      generated_at: options.generatedAt,
    },
    tokens: options.tokens ?? [],
    layout,
  };
  const content_hash = options.hasher !== undefined
    ? computeContentHash(unstamped, options.hasher)
    : computeContentHash(unstamped);
  return { ...unstamped, content_hash };
}
