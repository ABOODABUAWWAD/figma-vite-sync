/**
 * ci-publish core (WVL-41).
 *
 * Composes the two shipped CLIs into the CI publish pipeline (ADR-003):
 *
 *   1. layout-mapper  (WVL-39): layout manifest -> artifact, take its .layout node
 *   2. token-extractor (WVL-38): Vite repo token sources + that layout node
 *                                -> combined design-sync artifact
 *   3. shared-lib validateArtifact (WVL-37) as an explicit final gate
 *   4. only after all three succeed, copy the artifact to the publish path
 *
 * Any failure returns a non-zero exit code with a human-readable message and
 * writes NOTHING to the publish path. Intermediate files live in a temp dir.
 * Fully non-interactive; no Figma token involved.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { validateArtifact } from "../validate.js";
import { runCli as runMapperCli } from "../mapper/cli.js";
import { main as runExtractorMain } from "../extractor/cli.js";

const USAGE = `Usage: ci-publish --manifest <file> --out <file> [options]

Options:
  --manifest <file>     Layout manifest JSON (docs/layout-ids.md format) [required]
  --out <file>          Publish path for the final design-sync.json [required]
  --root <dir>          Vite repo root to extract tokens from (default: cwd)
  --repo <owner/name>   Source repo id (default: env GITHUB_REPOSITORY or DESIGN_SYNC_REPO)
  --commit <sha>        40-hex commit SHA (default: env GITHUB_SHA / DESIGN_SYNC_COMMIT)
  --generated-at <iso>  Timestamp to stamp (pin for reproducible output)

Environment: GITHUB_REPOSITORY, GITHUB_SHA are used automatically in GitHub Actions.`;

/** CLI failure carrying a message intended for stderr. */
export class CiPublishError extends Error {}

export interface CiPublishIo {
  log: (line: string) => void;
  error: (line: string) => void;
}

export interface CiPublishArgs {
  manifest: string;
  out: string;
  root: string;
  repo: string;
  commit: string;
  generatedAt?: string | undefined;
}

export function parseArgs(argv: readonly string[], env: NodeJS.ProcessEnv): CiPublishArgs {
  const values = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === undefined || !flag.startsWith("--")) {
      throw new CiPublishError(`Unexpected argument ${JSON.stringify(flag)}.\n\n${USAGE}`);
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new CiPublishError(`Flag ${flag} needs a value.\n\n${USAGE}`);
    }
    values.set(flag.slice(2), value);
    i += 1;
  }
  const manifest = values.get("manifest");
  const out = values.get("out");
  if (manifest === undefined) throw new CiPublishError(`Missing required flag --manifest.\n\n${USAGE}`);
  if (out === undefined) throw new CiPublishError(`Missing required flag --out.\n\n${USAGE}`);
  const repo = values.get("repo") ?? env["GITHUB_REPOSITORY"] ?? env["DESIGN_SYNC_REPO"];
  if (repo === undefined || repo.length === 0) {
    throw new CiPublishError(`Missing repo id: pass --repo owner/name or set GITHUB_REPOSITORY / DESIGN_SYNC_REPO.`);
  }
  const commit = values.get("commit") ?? env["GITHUB_SHA"] ?? env["DESIGN_SYNC_COMMIT"];
  if (commit === undefined || commit.length === 0) {
    throw new CiPublishError(`Missing source commit: pass --commit <sha> or set GITHUB_SHA / DESIGN_SYNC_COMMIT.`);
  }
  return {
    manifest,
    out,
    root: values.get("root") ?? ".",
    repo,
    commit,
    generatedAt: values.get("generated-at"),
  };
}

function readJson(filePath: string, what: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
  } catch (err) {
    throw new CiPublishError(`Cannot read ${what} at "${filePath}": ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Run the full compose-validate-publish pipeline. Returns a process exit
 * code; never throws. The publish path is only written on full success.
 */
export async function runCiPublish(
  argv: readonly string[],
  io: CiPublishIo,
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  let tmpDir: string | undefined;
  try {
    const args = parseArgs(argv, env);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "design-sync-ci-"));
    const mapperOut = path.join(tmpDir, "mapper-artifact.json");
    const layoutOut = path.join(tmpDir, "layout-node.json");
    const artifactOut = path.join(tmpDir, "design-sync.json");

    // Step 1: layout-mapper (WVL-39) — manifest -> validated artifact.
    io.log(`ci-publish: [1/4] layout-mapper: ${args.manifest}`);
    const mapperArgs = ["--manifest", args.manifest, "--out", mapperOut, "--repo", args.repo, "--commit", args.commit];
    if (args.generatedAt !== undefined) mapperArgs.push("--generated-at", args.generatedAt);
    const mapperCode = runMapperCli(mapperArgs, { log: io.log, error: io.error, now: () => new Date() });
    if (mapperCode !== 0) {
      throw new CiPublishError(`layout-mapper failed (exit ${mapperCode}) — nothing was published. See errors above.`);
    }

    // Extract the layout node from the mapper artifact for the extractor.
    const mapperArtifact = readJson(mapperOut, "layout-mapper output") as { layout?: unknown };
    if (typeof mapperArtifact.layout !== "object" || mapperArtifact.layout === null) {
      throw new CiPublishError(`layout-mapper output at "${mapperOut}" has no layout node — nothing was published.`);
    }
    fs.writeFileSync(layoutOut, JSON.stringify(mapperArtifact.layout, null, 2) + "\n", "utf8");

    // Step 2: token-extractor (WVL-38) — tokens from the Vite repo + the layout node.
    io.log(`ci-publish: [2/4] token-extractor: root ${args.root}`);
    const extractorArgs = [
      "--root", args.root,
      "--out", artifactOut,
      "--repo", args.repo,
      "--commit", args.commit,
      "--layout", layoutOut,
    ];
    if (args.generatedAt !== undefined) extractorArgs.push("--generated-at", args.generatedAt);
    const extractorCode = await runExtractorMain(extractorArgs);
    if (extractorCode !== 0) {
      throw new CiPublishError(`token-extractor failed (exit ${extractorCode}) — nothing was published. See errors above.`);
    }

    // Step 3: explicit final gate with the shared validation lib (WVL-37).
    io.log(`ci-publish: [3/4] validating combined artifact with the shared lib`);
    const artifact = readJson(artifactOut, "combined artifact");
    const result = validateArtifact(artifact);
    if (!result.ok) {
      throw new CiPublishError(
        "Combined artifact failed shared-lib validation — nothing was published:\n" +
          result.errors.map((e) => `  - [${e.code}] ${e.path}: ${e.message}`).join("\n"),
      );
    }

    // Step 4: publish (atomic: write temp in target dir, then rename).
    const outPath = path.resolve(args.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const tmpOut = path.join(path.dirname(outPath), `.${path.basename(outPath)}.tmp-${process.pid}`);
    fs.copyFileSync(artifactOut, tmpOut);
    fs.renameSync(tmpOut, outPath);
    io.log(`ci-publish: [4/4] published ${outPath} (commit ${args.commit.slice(0, 7)})`);
    return 0;
  } catch (err) {
    if (err instanceof CiPublishError) {
      io.error(`ci-publish: error: ${err.message}`);
      return 1;
    }
    io.error(`ci-publish: unexpected error: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
    return 1;
  } finally {
    if (tmpDir !== undefined) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
