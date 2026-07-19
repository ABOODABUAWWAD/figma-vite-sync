import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { validateArtifact } from "../../src/index.js";
import { runCiPublish } from "../../src/ci/publish.js";
import type { CiPublishIo } from "../../src/ci/publish.js";

const TESTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SAMPLE_VITE = path.join(TESTS, "extractor", "fixtures", "sample-vite");
const BROKEN_VITE = path.join(TESTS, "extractor", "fixtures", "broken-vite");
const MANIFEST = path.join(TESTS, "mapper", "fixtures", "sample-app.manifest.json");
const BAD_MANIFEST = path.join(TESTS, "mapper", "fixtures", "malformed.manifest.json");

const COMMIT = "a".repeat(40);
const GENERATED_AT = "2026-07-19T00:00:00.000Z";

let tmpDir: string;
let logs: string[];
let errors: string[];
let io: CiPublishIo;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wvl41-"));
  logs = [];
  errors = [];
  io = { log: (l) => logs.push(l), error: (l) => errors.push(l) };
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function outPath(): string {
  return path.join(tmpDir, "design-sync", "design-sync.json");
}

function baseArgs(overrides: Partial<Record<string, string>> = {}): string[] {
  const flags: Record<string, string> = {
    root: SAMPLE_VITE,
    manifest: MANIFEST,
    out: outPath(),
    repo: "owner/sample-vite",
    commit: COMMIT,
    "generated-at": GENERATED_AT,
    ...overrides,
  };
  return Object.entries(flags).flatMap(([k, v]) => [`--${k}`, v]);
}

describe("ci-publish pipeline (WVL-41)", () => {
  it("composes mapper + extractor and publishes a validated combined artifact", async () => {
    const code = await runCiPublish(baseArgs(), io, {});
    expect(errors).toEqual([]);
    expect(code).toBe(0);
    const artifact = JSON.parse(fs.readFileSync(outPath(), "utf8")) as Record<string, unknown>;
    // Shared-lib validation passes on what was published.
    expect(validateArtifact(artifact).ok).toBe(true);
    // Combined: tokens from the sample Vite repo AND the mapped layout tree.
    expect((artifact["tokens"] as unknown[]).length).toBeGreaterThan(0);
    expect((artifact["layout"] as { name: string }).name).toBe("App");
    expect(artifact["source"]).toMatchObject({ repo: "owner/sample-vite", commit: COMMIT });
  });

  it("is deterministic when commit and generated-at are pinned", async () => {
    expect(await runCiPublish(baseArgs(), io, {})).toBe(0);
    const first = fs.readFileSync(outPath(), "utf8");
    expect(await runCiPublish(baseArgs(), io, {})).toBe(0);
    expect(fs.readFileSync(outPath(), "utf8")).toBe(first);
  });

  it("reads repo and commit from GITHUB_REPOSITORY / GITHUB_SHA env", async () => {
    const args = baseArgs();
    const stripped = args.filter((_, i) => args[i - 1] !== "--repo" && args[i] !== "--repo" && args[i - 1] !== "--commit" && args[i] !== "--commit");
    const code = await runCiPublish(stripped, io, { GITHUB_REPOSITORY: "owner/from-env", GITHUB_SHA: COMMIT });
    expect(errors).toEqual([]);
    expect(code).toBe(0);
    const artifact = JSON.parse(fs.readFileSync(outPath(), "utf8")) as Record<string, unknown>;
    expect(artifact["source"]).toMatchObject({ repo: "owner/from-env", commit: COMMIT });
  });

  it("fails with a readable message and publishes nothing on a bad manifest", async () => {
    const code = await runCiPublish(baseArgs({ manifest: BAD_MANIFEST }), io, {});
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("nothing was published");
    expect(fs.existsSync(outPath())).toBe(false);
  });

  it("fails and publishes nothing when token extraction fails", async () => {
    const code = await runCiPublish(baseArgs({ root: BROKEN_VITE }), io, {});
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("token-extractor failed");
    expect(fs.existsSync(outPath())).toBe(false);
  });

  it("does not clobber an existing published artifact on failure", async () => {
    expect(await runCiPublish(baseArgs(), io, {})).toBe(0);
    const before = fs.readFileSync(outPath(), "utf8");
    expect(await runCiPublish(baseArgs({ manifest: BAD_MANIFEST }), io, {})).toBe(1);
    expect(fs.readFileSync(outPath(), "utf8")).toBe(before);
  });

  it("fails fast with usage help when repo or commit cannot be resolved", async () => {
    const args = ["--manifest", MANIFEST, "--out", outPath(), "--root", SAMPLE_VITE];
    expect(await runCiPublish(args, io, {})).toBe(1);
    expect(errors.join("\n")).toContain("Missing repo id");
  });
});
