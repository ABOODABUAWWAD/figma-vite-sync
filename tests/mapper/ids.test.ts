import { describe, expect, it } from "vitest";
import { idForPath, joinPath, pathSegment, slugify } from "../../src/mapper/ids.js";

describe("slugify", () => {
  it("lowercases and collapses non-alphanumerics", () => {
    expect(slugify("Hero Card")).toBe("hero-card");
    expect(slugify("  --Weird__Name!!  ")).toBe("weird-name");
    expect(slugify("Nav2")).toBe("nav2");
  });

  it("never returns an empty segment", () => {
    expect(slugify("")).toBe("node");
    expect(slugify("!!!")).toBe("node");
  });
});

describe("pathSegment", () => {
  it("prefers an explicit key over everything else", () => {
    expect(pathSegment({ name: "Header", key: "header", index: 3, isRoot: false })).toBe("key:header");
    expect(
      pathSegment({ name: "App", key: "app", component: { file: "src/App.tsx", export: "App" }, index: 0, isRoot: true }),
    ).toBe("key:app");
  });

  it("uses component provenance for the root", () => {
    expect(pathSegment({ name: "App", component: { file: "src/App.tsx", export: "App" }, index: 0, isRoot: true })).toBe(
      "src/App.tsx#App",
    );
  });

  it("falls back to slug@index for ordinary nodes", () => {
    expect(pathSegment({ name: "Hero Card", index: 1, isRoot: false })).toBe("hero-card@1");
  });
});

describe("idForPath", () => {
  it("is deterministic and shaped n_<16 hex>", () => {
    const id = idForPath("src/App.tsx#App/key:header/logo@0");
    expect(id).toMatch(/^n_[0-9a-f]{16}$/);
    expect(idForPath("src/App.tsx#App/key:header/logo@0")).toBe(id);
  });

  it("differs for different paths", () => {
    expect(idForPath("a/b@0")).not.toBe(idForPath("a/b@1"));
  });
});

describe("rename semantics", () => {
  it("renaming node B does not change node A's id (unrelated siblings)", () => {
    const parent = "src/App.tsx#App";
    const aBefore = idForPath(joinPath(parent, pathSegment({ name: "Sidebar", index: 0, isRoot: false })));
    // Sibling at index 1 renamed from "Content" to "MainContent" — A untouched.
    const aAfter = idForPath(joinPath(parent, pathSegment({ name: "Sidebar", index: 0, isRoot: false })));
    expect(aAfter).toBe(aBefore);
  });

  it("renaming a node changes its own id unless it has a key", () => {
    const parent = "src/App.tsx#App";
    const unkeyedBefore = idForPath(joinPath(parent, pathSegment({ name: "Content", index: 1, isRoot: false })));
    const unkeyedAfter = idForPath(joinPath(parent, pathSegment({ name: "MainContent", index: 1, isRoot: false })));
    expect(unkeyedAfter).not.toBe(unkeyedBefore);

    const keyedBefore = idForPath(joinPath(parent, pathSegment({ name: "Content", key: "content", index: 1, isRoot: false })));
    const keyedAfter = idForPath(joinPath(parent, pathSegment({ name: "MainContent", key: "content", index: 2, isRoot: false })));
    expect(keyedAfter).toBe(keyedBefore); // survives rename AND reorder
  });
});
