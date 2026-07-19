/// <reference types="node" />
/**
 * WVL-38 token-extractor tests: fixture extraction, normalization, naming,
 * shared-lib validation, determinism, and no-partial-artifact error paths.
 */

import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import { main } from "../../src/extractor/cli.js";
import { PLACEHOLDER_LAYOUT_ID } from "../../src/extractor/artifact.js";
import { cssVarToSegments, tokenNameToFigmaName } from "../../src/extractor/naming.js";
import { parseFontWeight, parseLength, parseLineHeight } from "../../src/extractor/units.js";
import { validateArtifact } from "../../src/validate.js";
import type { DesignSyncArtifact, SpacingToken, TypographyToken } from "../../src/types.js";

const SAMPLE = path.resolve("tests/extractor/fixtures/sample-vite");
const BROKEN = path.resolve("tests/extractor/fixtures/broken-vite");
const COMMIT = "ab".repeat(20);
const GENERATED_AT = "2026-07-19T00:00:00Z";

let tmpDir: string;
let stderrSpy: MockInstance;
let stdoutSpy: MockInstance;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wvl38-"));
  stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
});

afterEach(() => {
  stderrSpy.mockRestore();
  stdoutSpy.mockRestore();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function stderrText(): string {
  return stderrSpy.mock.calls.map((c) => String(c[0])).join("");
}

async function runSample(out: string, extra: string[] = []): Promise<number> {
  return main([
    "--root", SAMPLE,
    "--out", out,
    "--repo", "weavlon/sample-vite",
    "--commit", COMMIT,
    "--generated-at", GENERATED_AT,
    ...extra,
  ]);
}

function readArtifact(file: string): DesignSyncArtifact {
  return JSON.parse(fs.readFileSync(file, "utf8")) as DesignSyncArtifact;
}

describe("extractor against the sample-vite fixture", () => {
  it("emits the expected normalized token list (sorted by name)", async () => {
    const out = path.join(tmpDir, "design-sync.json");
    expect(await runSample(out)).toBe(0);
    const artifact = readArtifact(out);
    expect(artifact.tokens.map((t) => t.name)).toEqual([
      "color.accent",          // theme.extend.colors
      "color.brand",           // colors.brand.DEFAULT drops its segment
      "color.brand.primary",
      "color.surface.raised",  // CSS var
      "color.white",
      "spacing.4",
      "spacing.lg",            // CSS var
      "spacing.md",
      "spacing.xs",
      "typography.base",
      "typography.body",       // CSS composite
      "typography.lg",
    ]);
    // typography.badge (bare fontSize string) and --shadow-soft are not tokens.
  });

  it("normalizes values: rem->px at 16px base, CSS overrides Tailwind, composites", async () => {
    const out = path.join(tmpDir, "design-sync.json");
    await runSample(out);
    const byName = new Map(readArtifact(out).tokens.map((t) => [t.name, t]));

    // CSS custom property wins over the Tailwind color of the same name.
    expect(byName.get("color.brand.primary")).toMatchObject({ type: "color", value: "#1062fe" });
    expect(byName.get("color.brand")).toMatchObject({ value: "#161616" });
    expect(byName.get("color.surface.raised")).toMatchObject({ value: "rgba(0, 0, 0, 0.5)" });

    expect(byName.get("spacing.md") as SpacingToken).toMatchObject({ value: 16, unit: "rem" });
    expect(byName.get("spacing.4") as SpacingToken).toMatchObject({ value: 16, unit: "px" });
    expect(byName.get("spacing.xs") as SpacingToken).toMatchObject({ value: 4, unit: "rem" });
    expect(byName.get("spacing.lg") as SpacingToken).toMatchObject({ value: 32, unit: "rem" });

    expect((byName.get("typography.base") as TypographyToken).value).toEqual({
      font_family: "Inter", font_size: 16, font_weight: 400, line_height: 24,
    });
    // Unitless lineHeight 1.75 * 20px; fontWeight defaults to 400.
    expect((byName.get("typography.lg") as TypographyToken).value).toEqual({
      font_family: "Inter", font_size: 20, font_weight: 400, line_height: 35,
    });
    expect((byName.get("typography.body") as TypographyToken).value).toEqual({
      font_family: "IBM Plex Sans", font_size: 16, font_weight: 400, line_height: 24,
    });
  });

  it("emits an artifact that passes shared-lib validateArtifact, with the documented placeholder layout", async () => {
    const out = path.join(tmpDir, "design-sync.json");
    await runSample(out);
    const artifact = readArtifact(out);
    const result = validateArtifact(artifact);
    expect(result.ok).toBe(true);
    expect(artifact.schema_version).toBe("1.0.0");
    expect(artifact.source).toEqual({ repo: "weavlon/sample-vite", commit: COMMIT, generated_at: GENERATED_AT });
    expect(artifact.layout.id).toBe(PLACEHOLDER_LAYOUT_ID);
    expect(artifact.layout.children).toEqual([]);
  });

  it("is byte-identical across reruns with pinned commit/generated-at", async () => {
    const a = path.join(tmpDir, "a.json");
    const b = path.join(tmpDir, "b.json");
    expect(await runSample(a)).toBe(0);
    expect(await runSample(b)).toBe(0);
    expect(fs.readFileSync(a, "utf8")).toBe(fs.readFileSync(b, "utf8"));
  });

  it("embeds a layout-mapper root via --layout and still validates (composition path)", async () => {
    const layoutFile = path.join(tmpDir, "layout.json");
    fs.writeFileSync(layoutFile, JSON.stringify({
      id: "root", name: "App", type: "frame",
      size: { w: 1280, h: 720 }, position: { x: 0, y: 0 },
      children: [{ id: "n1", name: "Header", type: "frame", size: { w: 1280, h: 64 }, position: { x: 0, y: 0 }, children: [] }],
    }));
    const out = path.join(tmpDir, "design-sync.json");
    expect(await runSample(out, ["--layout", layoutFile])).toBe(0);
    const artifact = readArtifact(out);
    expect(validateArtifact(artifact).ok).toBe(true);
    expect(artifact.layout.id).toBe("root");
    expect(artifact.layout.children[0]?.name).toBe("Header");
  });
});

describe("error paths: non-zero exit, human-readable message, no partial artifact", () => {
  it("fails on a repo with no token sources", async () => {
    const emptyRoot = path.join(tmpDir, "empty");
    fs.mkdirSync(emptyRoot);
    const out = path.join(tmpDir, "out.json");
    const code = await main(["--root", emptyRoot, "--out", out, "--repo", "o/r", "--commit", COMMIT]);
    expect(code).toBe(1);
    expect(stderrText()).toContain("No token sources found");
    expect(fs.existsSync(out)).toBe(false);
  });

  it("fails on unparseable values (calc) and writes nothing", async () => {
    const out = path.join(tmpDir, "out.json");
    const code = await main(["--root", BROKEN, "--out", out, "--repo", "o/r", "--commit", COMMIT]);
    expect(code).toBe(1);
    expect(stderrText()).toContain("--spacing-bad");
    expect(stderrText()).toContain("calc");
    expect(fs.existsSync(out)).toBe(false);
    // No stray temp files left behind either.
    expect(fs.readdirSync(tmpDir).filter((f) => f.includes("out.json"))).toEqual([]);
  });

  it("fails on an invalid commit SHA with a clear message", async () => {
    const out = path.join(tmpDir, "out.json");
    const code = await main(["--root", SAMPLE, "--out", out, "--repo", "o/r", "--commit", "nope", "--generated-at", GENERATED_AT]);
    expect(code).toBe(1);
    expect(stderrText()).toContain("40-character");
    expect(fs.existsSync(out)).toBe(false);
  });

  it("fails when --root is not a directory", async () => {
    const code = await main(["--root", path.join(tmpDir, "missing"), "--repo", "o/r", "--commit", COMMIT]);
    expect(code).toBe(1);
    expect(stderrText()).toContain("not a directory");
  });
});

describe("naming and unit helpers (docs/token-naming.md)", () => {
  it("maps token names to Figma variable/style names (dots -> slashes)", () => {
    expect(tokenNameToFigmaName("color.brand.primary")).toBe("color/brand/primary");
    expect(cssVarToSegments("--color-brand-primary")).toEqual(["color", "brand", "primary"]);
  });

  it("normalizes lengths, line-heights, and font weights", () => {
    expect(parseLength("1rem", "t")).toEqual({ px: 16, unit: "rem" });
    expect(parseLength("12px", "t")).toEqual({ px: 12, unit: "px" });
    expect(parseLength(8, "t")).toEqual({ px: 8, unit: "px" });
    expect(parseLineHeight("1.5", 16, "t")).toBe(24);
    expect(parseLineHeight("24px", 16, "t")).toBe(24);
    expect(parseFontWeight("bold", "t")).toBe(700);
    expect(parseFontWeight("400", "t")).toBe(400);
    expect(() => parseLength("calc(1rem + 2px)", "t")).toThrowError(/Unparseable/);
  });
});

describe("bin entry point", () => {
  it("runs end-to-end via node bin/design-sync-extract.mjs", () => {
    const out = path.join(tmpDir, "cli-out.json");
    const stdout = execFileSync(process.execPath, [
      path.resolve("bin/design-sync-extract.mjs"),
      "--root", SAMPLE, "--out", out,
      "--repo", "weavlon/sample-vite", "--commit", COMMIT, "--generated-at", GENERATED_AT,
    ], { encoding: "utf8" });
    expect(stdout).toContain("12 tokens");
    expect(validateArtifact(JSON.parse(fs.readFileSync(out, "utf8"))).ok).toBe(true);
  });
});
