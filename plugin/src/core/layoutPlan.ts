/**
 * Diff-before-write layout planning (WVL-40, pure).
 *
 * Flattens the artifact's layout tree (parent-before-child) and diffs it
 * against a snapshot of managed nodes on the dedicated sync page, keyed
 * by the stable artifact node id (stored in pluginData by the adapter).
 * Unchanged nodes => skip ops; managed nodes missing from the artifact
 * => delete ops. Zero-diff artifact => zero mutating ops.
 */

import type { LayoutNode } from "../../../src/types.js";
import type { DesiredNodeProps, ExistingLayoutState, LayoutOp } from "./types.js";

const POS_EPS = 1e-3;

interface DesiredFlat {
  id: string;
  parentId: string | null;
  index: number;
  artifactType: LayoutNode["type"];
  props: DesiredNodeProps;
}

function flatten(node: LayoutNode, parentId: string | null, index: number, out: DesiredFlat[]): void {
  out.push({
    id: node.id,
    parentId,
    index,
    artifactType: node.type,
    props: { name: node.name, x: node.position.x, y: node.position.y, w: node.size.w, h: node.size.h },
  });
  node.children.forEach((child, i) => flatten(child, node.id, i, out));
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) < POS_EPS;
}

export function planLayout(root: LayoutNode, existing: ExistingLayoutState): LayoutOp[] {
  const desired: DesiredFlat[] = [];
  flatten(root, null, 0, desired);
  const desiredIds = new Set(desired.map((d) => d.id));
  const ops: LayoutOp[] = [];

  for (const d of desired) {
    const label = `${d.id} (${d.props.name})`;
    const ex = existing[d.id];
    if (ex === undefined) {
      ops.push({ kind: "create-node", id: d.id, parentId: d.parentId, index: d.index, artifactType: d.artifactType, props: d.props });
      continue;
    }
    const changes: Partial<DesiredNodeProps> & { parentId?: string | null; index?: number } = {};
    if (ex.name !== d.props.name) changes.name = d.props.name;
    if (!near(ex.x, d.props.x)) changes.x = d.props.x;
    if (!near(ex.y, d.props.y)) changes.y = d.props.y;
    if (!near(ex.w, d.props.w)) changes.w = d.props.w;
    if (!near(ex.h, d.props.h)) changes.h = d.props.h;
    if (ex.parentId !== d.parentId) changes.parentId = d.parentId;
    if (ex.index !== d.index || ex.parentId !== d.parentId) changes.index = d.index;
    if (Object.keys(changes).length > 0) {
      ops.push({ kind: "update-node", id: d.id, changes, label });
    } else {
      ops.push({ kind: "skip-node", id: d.id, label });
    }
  }

  // Managed nodes no longer in the artifact: delete, unless an ancestor is
  // also being deleted (removing the ancestor removes the subtree).
  for (const id of Object.keys(existing).sort()) {
    if (desiredIds.has(id)) continue;
    let ancestor = existing[id]!.parentId;
    let coveredByAncestor = false;
    while (ancestor !== null) {
      if (!desiredIds.has(ancestor) && existing[ancestor] !== undefined) {
        coveredByAncestor = true;
        break;
      }
      ancestor = existing[ancestor]?.parentId ?? null;
    }
    if (!coveredByAncestor) {
      ops.push({ kind: "delete-node", id, label: `${id} (${existing[id]!.name})` });
    }
  }

  return ops;
}
