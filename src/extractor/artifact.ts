/**
 * Assemble a design-sync.json artifact from extracted tokens.
 *
 * Layout: WVL-39 (layout-mapper) owns real layout extraction. Until its output
 * is merged (via `--layout <file>`), the extractor embeds a documented
 * placeholder root frame so the artifact satisfies the schema.
 */

import { ExtractError } from "./errors.js";
import { SCHEMA_VERSION } from "../types.js";
import { computeContentHash } from "../validate.js";
import type { DesignSyncArtifact, LayoutNode, Token } from "../types.js";

export const PLACEHOLDER_LAYOUT_ID = "layout-placeholder-root";

/**
 * Placeholder layout root (empty 0x0 frame, stable id). Replaced by the
 * layout-mapper's tree via `--layout` once WVL-39 lands.
 */
export function placeholderLayout(): LayoutNode {
  return {
    id: PLACEHOLDER_LAYOUT_ID,
    name: "Placeholder (layout-mapper output pending — WVL-39)",
    type: "frame",
    size: { w: 0, h: 0 },
    position: { x: 0, y: 0 },
    children: [],
  };
}

/** Deterministic token order: sorted by name (code-unit order). */
export function sortTokens(tokens: readonly Token[]): Token[] {
  return [...tokens].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * Merge token lists by name: later lists override earlier ones
 * (CSS custom properties override Tailwind — documented precedence).
 */
export function mergeTokens(...lists: readonly (readonly Token[])[]): Token[] {
  const byName = new Map<string, Token>();
  for (const list of lists) {
    for (const t of list) byName.set(t.name, t);
  }
  return sortTokens([...byName.values()]);
}

export interface BuildArtifactOptions {
  repo: string;
  commit: string;
  generatedAt: string;
  tokens: readonly Token[];
  layout?: LayoutNode | undefined;
}

const GIT_SHA_RE = /^[0-9a-f]{40}$/;

/** Build and stamp (content_hash) a complete artifact. Tokens are sorted. */
export function buildArtifact(opts: BuildArtifactOptions): DesignSyncArtifact {
  if (!GIT_SHA_RE.test(opts.commit)) {
    throw new ExtractError(
      `Invalid commit ${JSON.stringify(opts.commit)}: expected a full 40-character lowercase hex git SHA (pass --commit or set DESIGN_SYNC_COMMIT).`,
    );
  }
  if (Number.isNaN(Date.parse(opts.generatedAt))) {
    throw new ExtractError(`Invalid --generated-at ${JSON.stringify(opts.generatedAt)}: expected an ISO-8601 timestamp.`);
  }
  const artifact: Omit<DesignSyncArtifact, "content_hash"> = {
    schema_version: SCHEMA_VERSION,
    source: { repo: opts.repo, commit: opts.commit, generated_at: opts.generatedAt },
    tokens: sortTokens(opts.tokens),
    layout: opts.layout ?? placeholderLayout(),
  };
  const content_hash = computeContentHash(artifact as unknown as Record<string, unknown>);
  return { ...artifact, content_hash };
}
