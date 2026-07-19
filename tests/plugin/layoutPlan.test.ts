import { describe, expect, it } from "vitest";
import type { LayoutNode } from "../../src/types.js";
import { planLayout } from "../../plugin/src/core/layoutPlan.js";
import type { ExistingLayoutState } from "../../plugin/src/core/types.js";
import fixture from "../fixtures/valid.json";

const root = fixture.layout as LayoutNode;

/** Snapshot exactly matching the fixture layout after one apply. */
function appliedState(): ExistingLayoutState {
  const state: ExistingLayoutState = {};
  const walk = (node: LayoutNode, parentId: string | null, index: number): void => {
    state[node.id] = {
      id: node.id,
      name: node.name,
      parentId,
      index,
      x: node.position.x,
      y: node.position.y,
      w: node.size.w,
      h: node.size.h,
    };
    node.children.forEach((c, i) => walk(c, node.id, i));
  };
  walk(root, null, 0);
  return state;
}

describe("planLayout", () => {
  it("creates the whole tree parent-before-child on an empty page", () => {
    const ops = planLayout(root, {});
    expect(ops.every((o) => o.kind === "create-node")).toBe(true);
    const ids = ops.map((o) => (o.kind === "create-node" ? o.id : ""));
    expect(ids).toEqual(["page.home", "page.home.header", "page.home.header.title", "page.home.hero"]);
    // Every parent id appears before its children.
    expect(ids.indexOf("page.home")).toBeLessThan(ids.indexOf("page.home.header"));
    expect(ids.indexOf("page.home.header")).toBeLessThan(ids.indexOf("page.home.header.title"));
  });

  it("is idempotent: unchanged artifact yields only skips (zero mutations)", () => {
    const ops = planLayout(root, appliedState());
    expect(ops.every((o) => o.kind === "skip-node")).toBe(true);
    expect(ops).toHaveLength(4);
  });

  it("emits a minimal update when one node moves", () => {
    const state = appliedState();
    state["page.home.hero"] = { ...state["page.home.hero"]!, y: 100 };
    const ops = planLayout(root, state);
    const updates = ops.filter((o) => o.kind === "update-node");
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ id: "page.home.hero", changes: { y: 64 } });
    expect(ops.filter((o) => o.kind === "skip-node")).toHaveLength(3);
  });

  it("emits a rename-only update when the name drifts", () => {
    const state = appliedState();
    state["page.home.header"] = { ...state["page.home.header"]!, name: "Renamed by designer" };
    const ops = planLayout(root, state);
    const update = ops.find((o) => o.kind === "update-node");
    expect(update).toMatchObject({ id: "page.home.header", changes: { name: "Header" } });
  });

  it("reparents and reorders when the tree shape changes", () => {
    const state = appliedState();
    state["page.home.header.title"] = { ...state["page.home.header.title"]!, parentId: "page.home.hero", index: 0 };
    const ops = planLayout(root, state);
    const update = ops.find((o) => o.kind === "update-node");
    expect(update).toMatchObject({
      id: "page.home.header.title",
      changes: { parentId: "page.home.header", index: 0 },
    });
  });

  it("deletes managed nodes missing from the artifact, skipping covered subtrees", () => {
    const state = appliedState();
    state["stale.parent"] = { id: "stale.parent", name: "Old", parentId: null, index: 1, x: 0, y: 0, w: 10, h: 10 };
    state["stale.child"] = { id: "stale.child", name: "Old child", parentId: "stale.parent", index: 0, x: 0, y: 0, w: 5, h: 5 };
    const ops = planLayout(root, state);
    const deletes = ops.filter((o) => o.kind === "delete-node");
    // Only the top stale node is deleted; the child goes with its subtree.
    expect(deletes).toHaveLength(1);
    expect(deletes[0]).toMatchObject({ id: "stale.parent" });
  });
});
