/**
 * Stable layout-node id generation (WVL-39).
 *
 * Ids are derived from a node's STRUCTURAL PATH from the root of the layout
 * manifest, so renaming one node never changes the id of any unrelated node.
 * Full convention: docs/layout-ids.md.
 *
 * Path segment per node:
 *   - explicit `key` on the manifest node  -> "key:<key>"
 *   - root with component provenance      -> "<file>#<export>"
 *   - otherwise                            -> "<slug(name)>@<sibling-index>"
 * The path is segments joined with "/"; the id is
 *   "n_" + first 16 hex chars of sha256(path).
 *
 * Runtime-agnostic (uses the shared pure-JS sha256).
 */

import { sha256HexOfString } from "../sha256.js";

/** How many hex chars of the sha256 we keep. 16 (64 bits) is plenty for one artifact. */
const ID_HASH_LENGTH = 16;

/** Prefix so ids are self-evidently mapper-generated and never start with a digit. */
const ID_PREFIX = "n_";

/**
 * Lowercase a name and reduce it to [a-z0-9-]. Non-alphanumeric runs collapse
 * to a single "-"; leading/trailing dashes are trimmed. Empty results become
 * "node" so a segment is never blank.
 */
export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "node";
}

/** Inputs needed to compute one node's path segment. */
export interface SegmentInput {
  name: string;
  /** Explicit stable key from the manifest, if any. */
  key?: string | undefined;
  /** Component provenance (root nodes typically carry this). */
  component?: { file: string; export: string } | undefined;
  /** Index among siblings (0 for the root). */
  index: number;
  isRoot: boolean;
}

/** Compute one node's path segment per the documented convention. */
export function pathSegment(input: SegmentInput): string {
  if (input.key !== undefined) return `key:${input.key}`;
  if (input.isRoot && input.component !== undefined) {
    return `${input.component.file}#${input.component.export}`;
  }
  return `${slugify(input.name)}@${input.index}`;
}

/** Join a parent path and a child segment. */
export function joinPath(parentPath: string, segment: string): string {
  return parentPath.length === 0 ? segment : `${parentPath}/${segment}`;
}

/** Derive the stable node id from a structural path string. */
export function idForPath(path: string): string {
  return ID_PREFIX + sha256HexOfString(path).slice(0, ID_HASH_LENGTH);
}
