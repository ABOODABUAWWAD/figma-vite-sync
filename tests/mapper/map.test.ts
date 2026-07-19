import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateArtifact } from "../../src/index.js";
import { buildArtifact, mapLayout, MapError } from "../../src/mapper/map.js";
import { parseManifest } from "../../src/mapper/manifest.js";
import type { LayoutManifest } from "../../src/mapper/manifest.js";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const COMMIT = "a".repeat(40);
const GENERATED_AT = "2026-07-19T00:00:00.000Z";

function loadSampleManifest(): LayoutManifest {
  const json: unknown = JSON.parse(fs.readFileSync(path.join(FIXTURES, "sample-app.manifest.json"), "utf8"));
  const parsed = parseManifest(json);
  if (!parsed.ok) throw new Error("fixture should be valid: " + parsed.errors.join("; "));
  return parsed.manifest;
}

describe("mapLayout on the sample Vite app fixture", () => {
  const layout = mapLayout(loadSampleManifest());

  it("produces the expected nesting structure", () => {
    expect(layout.name).toBe("App");
    expect(layout.type).toBe("frame");
    expect(layout.children.map((c) => c.name)).toEqual(["Header", "Hero Card"]);
    const header = layout.children[0]!;
    expect(header.children.map((c) => c.name)).toEqual(["Logo", "Nav"]);
    expect(header.children[1]!.children.map((c) => c.name)).toEqual(["Home", "Docs"]);
    const hero = layout.children[1]!;
    expect(hero.type).toBe("component");
    expect(hero.children.map((c) => c.name)).toEqual(["Title", "Subtitle"]);
  });

  it("carries sizing and (defaulted) position through", () => {
    expect(layout.size).toEqual({ w: 1440, h: 900 });
    expect(layout.position).toEqual({ x: 0, y: 0 }); // defaulted — fixture omits root position
    const nav = layout.children[0]!.children[1]!;
    expect(nav.size).toEqual({ w: 320, h: 32 });
    expect(nav.position).toEqual({ x: 1096, y: 16 });
    const docs = nav.children[1]!;
    expect(docs.position).toEqual({ x: 80, y: 4 });
    expect(docs.type).toBe("text");
  });

  it("assigns stable, unique, documented-format ids", () => {
    const ids: string[] = [];
    const walk = (n: typeof layout): void => {
      ids.push(n.id);
      n.children.forEach(walk);
    };
    walk(layout);
    expect(ids).toHaveLength(9);
    expect(new Set(ids).size).toBe(9);
    for (const id of ids) expect(id).toMatch(/^n_[0-9a-f]{16}$/);
  });

  it("keeps unrelated ids stable when one node is renamed", () => {
    const renamed = loadSampleManifest();
    renamed.root.children![1]!.name = "Renamed Hero"; // rename Hero Card
    const after = mapLayout(renamed);
    // Header subtree (unrelated to the rename) keeps every id.
    expect(after.children[0]).toEqual(layout.children[0]);
    // Root is keyed by component provenance, not by children — unchanged.
    expect(after.id).toBe(layout.id);
    // The renamed node itself gets a new id (documented semantics).
    expect(after.children[1]!.id).not.toBe(layout.children[1]!.id);
  });

  it("keyed nodes keep their id when renamed", () => {
    const renamed = loadSampleManifest();
    renamed.root.children![0]!.name = "Top Bar"; // Header has key:"header"
    const after = mapLayout(renamed);
    expect(after.children[0]!.id).toBe(layout.children[0]!.id);
    // ...and its descendants' ids survive too (path goes through the key).
    expect(after.children[0]!.children.map((c) => c.id)).toEqual(layout.children[0]!.children.map((c) => c.id));
  });

  it("rejects id collisions with a readable error", () => {
    const m = loadSampleManifest();
    m.root.children![0]!.children!.push({ ...m.root.children![0]!.children![0]! }); // same name...
    // ...different index, so no collision; force one via duplicate keys at different depths
    const dup: LayoutManifest = {
      version: 1,
      root: {
        name: "R",
        key: "same",
        size: { w: 1, h: 1 },
        children: [],
      },
    };
    expect(() => mapLayout(dup)).not.toThrow();
    const collide: LayoutManifest = {
      version: 1,
      root: {
        name: "R",
        size: { w: 1, h: 1 },
        children: [
          { name: "X", key: "k", size: { w: 1, h: 1 } },
          { name: "Y", key: "k", size: { w: 1, h: 1 } },
        ],
      },
    };
    expect(() => mapLayout(collide)).toThrow(MapError);
  });
});

describe("buildArtifact", () => {
  const manifest = loadSampleManifest();

  it("emits a full artifact that passes shared-lib validation", () => {
    const artifact = buildArtifact({ manifest, repo: "owner/figma-vite-sync", commit: COMMIT, generatedAt: GENERATED_AT });
    expect(artifact.schema_version).toBe("1.0.0");
    expect(artifact.source).toEqual({ repo: "owner/figma-vite-sync", commit: COMMIT, generated_at: GENERATED_AT });
    expect(artifact.tokens).toEqual([]);
    const result = validateArtifact(artifact);
    expect(result).toMatchObject({ ok: true });
  });

  it("is deterministic: same inputs give byte-identical output", () => {
    const a = buildArtifact({ manifest: loadSampleManifest(), repo: "o/r", commit: COMMIT, generatedAt: GENERATED_AT });
    const b = buildArtifact({ manifest: loadSampleManifest(), repo: "o/r", commit: COMMIT, generatedAt: GENERATED_AT });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("passes extractor tokens through and still validates", () => {
    const tokens: unknown = JSON.parse(fs.readFileSync(path.join(FIXTURES, "tokens.json"), "utf8"));
    const artifact = buildArtifact({
      manifest,
      tokens: tokens as never,
      repo: "o/r",
      commit: COMMIT,
      generatedAt: GENERATED_AT,
    });
    expect(artifact.tokens).toHaveLength(2);
    expect(validateArtifact(artifact)).toMatchObject({ ok: true });
  });
});

describe("parseManifest failures", () => {
  it("collects readable errors for a structurally invalid manifest", () => {
    const json: unknown = JSON.parse(fs.readFileSync(path.join(FIXTURES, "invalid-structure.manifest.json"), "utf8"));
    const parsed = parseManifest(json);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    const all = parsed.errors.join("\n");
    expect(all).toContain("root.name");
    expect(all).toContain("root.size.w");
    expect(all).toContain('duplicate key "dup"');
  });

  it("rejects non-objects and wrong versions", () => {
    expect(parseManifest(null).ok).toBe(false);
    expect(parseManifest([]).ok).toBe(false);
    const parsed = parseManifest({ version: 2, root: { name: "x", size: { w: 1, h: 1 } } });
    expect(parsed.ok).toBe(false);
  });
});
