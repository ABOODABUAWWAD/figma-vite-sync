#!/usr/bin/env tsx
/**
 * layout-mapper CLI (WVL-39).
 *
 * Reads a layout manifest (docs/layout-ids.md), maps it to a design-sync
 * artifact, validates it with the shared library, and only then writes the
 * output atomically (temp file + rename) — a failure never leaves a partial
 * artifact behind.
 *
 * Usage:
 *   tsx src/mapper/cli.ts --manifest <file> --out <file> \
 *     --repo <owner/name> --commit <40-hex-sha> \
 *     [--tokens <file>] [--generated-at <iso8601>]
 */

import * as fs from "node:fs";
import * as path from "node:path";
import nodeProcess from "node:process";
import { fileURLToPath } from "node:url";
import { validateArtifact } from "../validate.js";
import type { Token } from "../types.js";
import { buildArtifact, MapError } from "./map.js";
import { parseManifest } from "./manifest.js";

const USAGE = `Usage: layout-mapper --manifest <file> --out <file> --repo <owner/name> --commit <sha> [--tokens <file>] [--generated-at <iso8601>]

  --manifest      Layout manifest JSON (format: docs/layout-ids.md)
  --out           Where to write the design-sync artifact JSON
  --repo          Source repository identifier, e.g. "owner/figma-vite-sync"
  --commit        Full 40-character git commit SHA the manifest reflects
  --tokens        Optional token array JSON (WVL-38 extractor output) to embed
  --generated-at  Optional ISO-8601 timestamp (defaults to now; inject for reproducible output)`;

/** CLI failure with a message for stderr. */
export class CliError extends Error {}

interface CliArgs {
  manifest: string;
  out: string;
  repo: string;
  commit: string;
  tokens?: string | undefined;
  generatedAt?: string | undefined;
}

export function parseArgs(argv: string[]): CliArgs {
  const values = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === undefined || !flag.startsWith("--")) {
      throw new CliError(`Unexpected argument ${JSON.stringify(flag)}.\n\n${USAGE}`);
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new CliError(`Flag ${flag} needs a value.\n\n${USAGE}`);
    }
    values.set(flag.slice(2), value);
    i += 1;
  }
  const require = (name: string): string => {
    const v = values.get(name);
    if (v === undefined) throw new CliError(`Missing required flag --${name}.\n\n${USAGE}`);
    return v;
  };
  return {
    manifest: require("manifest"),
    out: require("out"),
    repo: require("repo"),
    commit: require("commit"),
    tokens: values.get("tokens"),
    generatedAt: values.get("generated-at"),
  };
}

function readJsonFile(filePath: string, what: string): unknown {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    throw new CliError(`Cannot read ${what} at "${filePath}": ${err instanceof Error ? err.message : String(err)}`);
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch (err) {
    throw new CliError(`${what} at "${filePath}" is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function loadTokens(filePath: string): Token[] {
  const json = readJsonFile(filePath, "tokens file");
  if (!Array.isArray(json)) {
    throw new CliError(`Tokens file "${filePath}" must be a JSON array of tokens (WVL-38 extractor output).`);
  }
  // Shapes are fully checked by the shared validateArtifact pass below.
  return json as Token[];
}

/** Write only after validation succeeded: temp file in the same dir, then rename. */
function writeAtomically(outPath: string, contents: string): void {
  const dir = path.dirname(outPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(outPath)}.tmp-${nodeProcess.pid}`);
  try {
    fs.writeFileSync(tmp, contents, "utf8");
    fs.renameSync(tmp, outPath);
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* best effort */
    }
    throw new CliError(`Failed to write artifact to "${outPath}": ${err instanceof Error ? err.message : String(err)}`);
  }
}

export interface CliIo {
  log: (line: string) => void;
  error: (line: string) => void;
  now: () => Date;
}

/**
 * Run the CLI against argv (flags only, no program name). Returns the exit
 * code; never throws. Exported so tests can drive it without spawning.
 */
export function runCli(argv: string[], io: CliIo): number {
  try {
    const args = parseArgs(argv);
    const manifestJson = readJsonFile(args.manifest, "layout manifest");
    const parsed = parseManifest(manifestJson);
    if (!parsed.ok) {
      throw new CliError(
        `Layout manifest "${args.manifest}" is invalid:\n` +
          parsed.errors.map((m) => `  - ${m}`).join("\n") +
          "\nSee docs/layout-ids.md for the manifest format.",
      );
    }
    const tokens = args.tokens !== undefined ? loadTokens(args.tokens) : [];
    const artifact = buildArtifact({
      manifest: parsed.manifest,
      tokens,
      repo: args.repo,
      commit: args.commit,
      generatedAt: args.generatedAt ?? io.now().toISOString(),
    });
    const result = validateArtifact(artifact);
    if (!result.ok) {
      throw new CliError(
        "Generated artifact failed shared-lib validation (this is a bug or bad input — nothing was written):\n" +
          result.errors.map((e) => `  - [${e.code}] ${e.path}: ${e.message}`).join("\n"),
      );
    }
    writeAtomically(args.out, JSON.stringify(artifact, null, 2) + "\n");
    io.log(`Wrote design-sync artifact to ${args.out} (content_hash ${artifact.content_hash.slice(0, 12)}…).`);
    return 0;
  } catch (err) {
    if (err instanceof CliError || err instanceof MapError) {
      io.error(`layout-mapper: ${err.message}`);
    } else {
      io.error(`layout-mapper: unexpected error: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
    }
    return 1;
  }
}

/* c8 ignore start — thin process entry, exercised via runCli in tests */
const isDirectRun = (() => {
  const entry = nodeProcess.argv[1];
  return entry !== undefined && path.resolve(entry) === fileURLToPath(import.meta.url);
})();
if (isDirectRun) {
  nodeProcess.exit(
    runCli(nodeProcess.argv.slice(2), {
      log: (line) => nodeProcess.stdout.write(line + "\n"),
      error: (line) => nodeProcess.stderr.write(line + "\n"),
      now: () => new Date(),
    }),
  );
}
/* c8 ignore stop */
