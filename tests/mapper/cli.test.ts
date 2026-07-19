import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { validateArtifact } from "../../src/index.js";
import { runCli } from "../../src/mapper/cli.js";
import type { CliIo } from "../../src/mapper/cli.js";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const COMMIT = "b".repeat(40);
const GENERATED_AT = "2026-07-19T00:00:00.000Z";

let tmpDir: string;
let logs: string[];
let errors: string[];
let io: CliIo;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wvl39-"));
  logs = [];
  errors = [];
  io = {
    log: (l) => logs.push(l),
    error: (l) => errors.push(l),
    now: () => new Date("2026-07-19T12:34:56.000Z"),
  };
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function outPath(): string {
  return path.join(tmpDir, "out", "design-sync.json");
}

function baseArgs(manifestFile: string): string[] {
  return [
    "--manifest", path.join(FIXTURES, manifestFile),
    "--out", outPath(),
    "--repo", "owner/figma-vite-sync",
    "--commit", COMMIT,
    "--generated-at", GENERATED_AT,
  ];
}

describe("layout-mapper CLI", () => {
  it("writes a validated artifact and exits 0", () => {
    const code = runCli(baseArgs("sample-app.manifest.json"), io);
    expect(errors).toEqual([]);
    expect(code).toBe(0);
    const written: unknown = JSON.parse(fs.readFileSync(outPath(), "utf8"));
    expect(validateArtifact(written)).toMatchObject({ ok: true });
    expect(logs.join("\n")).toContain("Wrote design-sync artifact");
  });

  it("is deterministic across runs (byte-identical files)", () => {
    expect(runCli(baseArgs("sample-app.manifest.json"), io)).toBe(0);
    const first = fs.readFileSync(outPath(), "utf8");
    expect(runCli(baseArgs("sample-app.manifest.json"), io)).toBe(0);
    expect(fs.readFileSync(outPath(), "utf8")).toBe(first);
  });

  it("embeds --tokens content and the artifact still validates", () => {
    const code = runCli([...baseArgs("sample-app.manifest.json"), "--tokens", path.join(FIXTURES, "tokens.json")], io);
    expect(code).toBe(0);
    const written = JSON.parse(fs.readFileSync(outPath(), "utf8")) as { tokens: unknown[] };
    expect(written.tokens).toHaveLength(2);
    expect(validateArtifact(written)).toMatchObject({ ok: true });
  });

  it("uses io.now() when --generated-at is omitted", () => {
    const args = baseArgs("sample-app.manifest.json").filter((a) => a !== "--generated-at" && a !== GENERATED_AT);
    expect(runCli(args, io)).toBe(0);
    const written = JSON.parse(fs.readFileSync(outPath(), "utf8")) as { source: { generated_at: string } };
    expect(written.source.generated_at).toBe("2026-07-19T12:34:56.000Z");
  });

  it("missing manifest file: exit 1, readable message, no output", () => {
    const code = runCli(baseArgs("does-not-exist.json"), io);
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("Cannot read layout manifest");
    expect(fs.existsSync(outPath())).toBe(false);
  });

  it("malformed JSON manifest: exit 1, readable message, no output", () => {
    const code = runCli(baseArgs("malformed.manifest.json"), io);
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("not valid JSON");
    expect(fs.existsSync(outPath())).toBe(false);
  });

  it("structurally invalid manifest: exit 1, lists problems, no output", () => {
    const code = runCli(baseArgs("invalid-structure.manifest.json"), io);
    expect(code).toBe(1);
    const msg = errors.join("\n");
    expect(msg).toContain("is invalid");
    expect(msg).toContain("root.name");
    expect(fs.existsSync(outPath())).toBe(false);
  });

  it("bad --commit is caught by shared validation before any write", () => {
    const args = baseArgs("sample-app.manifest.json").map((a) => (a === COMMIT ? "not-a-sha" : a));
    const code = runCli(args, io);
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("failed shared-lib validation");
    expect(fs.existsSync(outPath())).toBe(false);
    // no partial/temp files left behind either
    expect(fs.existsSync(path.dirname(outPath())) ? fs.readdirSync(path.dirname(outPath())) : []).toEqual([]);
  });

  it("missing required flags: exit 1 with usage", () => {
    const code = runCli(["--manifest", "x.json"], io);
    expect(code).toBe(1);
    expect(errors.join("\n")).toContain("Missing required flag --out");
    expect(errors.join("\n")).toContain("Usage:");
  });
});
