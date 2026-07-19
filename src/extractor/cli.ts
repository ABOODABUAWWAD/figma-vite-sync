/// <reference types="node" />
/**
 * design-sync-extract — token-extractor CLI (WVL-38).
 *
 * Reads a Vite repo's token sources (Tailwind config and/or CSS custom
 * properties), emits a validated design-sync.json artifact. Never writes a
 * partial artifact: output is validated first, written to a temp file, then
 * renamed into place. Deterministic for unchanged input when --commit and
 * --generated-at are pinned.
 */

import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseArgs } from "node:util";
import { ExtractError } from "./errors.js";
import { parseCssVarDeclarations, tokensFromCssVars } from "./css-vars.js";
import { loadTailwindTheme, tokensFromTailwindTheme } from "./tailwind.js";
import { buildArtifact, mergeTokens } from "./artifact.js";
import { validateArtifact } from "../validate.js";
import type { CssVarDeclaration } from "./css-vars.js";
import type { LayoutNode, Token } from "../types.js";

const USAGE = `Usage: design-sync-extract --root <vite-repo-dir> [options]

Options:
  --root <dir>          Vite repo to extract from (default: cwd)
  --out <file>          Output artifact path (default: <root>/design-sync.json)
  --repo <owner/name>   Source repo id (or env DESIGN_SYNC_REPO) [required]
  --commit <sha>        40-hex commit SHA (or env DESIGN_SYNC_COMMIT / GITHUB_SHA;
                        falls back to \`git rev-parse HEAD\` in --root)
  --generated-at <iso>  Timestamp to stamp (or env DESIGN_SYNC_GENERATED_AT;
                        default: now) — pin it for byte-identical reruns
  --tailwind <file>     Tailwind config path (default: auto-detect in --root)
  --css <file>          CSS file with custom properties (repeatable;
                        default: all *.css under <root>/src, sorted)
  --layout <file>       JSON file with a layout root node (layout-mapper output)
                        to embed instead of the documented placeholder
  --help                Show this help`;

const TAILWIND_CANDIDATES = ["tailwind.config.ts", "tailwind.config.js", "tailwind.config.mjs", "tailwind.config.cjs"];

function findCssFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && !entry.name.startsWith(".")) walk(full);
      } else if (entry.name.endsWith(".css")) {
        out.push(full);
      }
    }
  };
  walk(dir);
  return out.sort();
}

function resolveCommit(flag: string | undefined, root: string): string {
  const fromEnv = flag ?? process.env["DESIGN_SYNC_COMMIT"] ?? process.env["GITHUB_SHA"];
  if (fromEnv !== undefined) return fromEnv;
  try {
    // Controlled exec: fixed binary + fixed args, no shell interpolation.
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    throw new ExtractError(
      `Cannot determine the source commit: pass --commit, set DESIGN_SYNC_COMMIT/GITHUB_SHA, or run against a git checkout.`,
    );
  }
}

function readLayoutFile(layoutPath: string): LayoutNode {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(layoutPath, "utf8"));
  } catch (err) {
    throw new ExtractError(`Cannot read layout file ${layoutPath}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ExtractError(`Layout file ${layoutPath} must contain a single layout node object.`);
  }
  return parsed as LayoutNode; // full validation happens via validateArtifact below
}

/** Validate then atomically write: temp file in the target dir, then rename. */
function writeArtifactAtomically(outPath: string, artifact: unknown): void {
  const result = validateArtifact(artifact);
  if (!result.ok) {
    const details = result.errors.map((e) => `  - [${e.code}] ${e.path}: ${e.message}`).join("\n");
    throw new ExtractError(`Generated artifact failed schema validation — nothing was written:\n${details}`);
  }
  const dir = path.dirname(outPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(outPath)}.tmp-${process.pid}`);
  fs.writeFileSync(tmp, JSON.stringify(artifact, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, outPath);
}

/** Run the extractor. Returns a process exit code; writes only on success. */
export async function main(argv: readonly string[]): Promise<number> {
  let values: Record<string, string | string[] | boolean | undefined>;
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: {
        root: { type: "string" },
        out: { type: "string" },
        repo: { type: "string" },
        commit: { type: "string" },
        "generated-at": { type: "string" },
        tailwind: { type: "string" },
        css: { type: "string", multiple: true },
        layout: { type: "string" },
        help: { type: "boolean" },
      },
    }));
  } catch (err) {
    process.stderr.write(`design-sync-extract: ${err instanceof Error ? err.message : String(err)}\n${USAGE}\n`);
    return 1;
  }
  if (values["help"] === true) {
    process.stdout.write(USAGE + "\n");
    return 0;
  }

  try {
    const root = path.resolve((values["root"] as string | undefined) ?? ".");
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
      throw new ExtractError(`--root ${root} is not a directory.`);
    }
    const outPath = path.resolve((values["out"] as string | undefined) ?? path.join(root, "design-sync.json"));
    const repo = (values["repo"] as string | undefined) ?? process.env["DESIGN_SYNC_REPO"];
    if (repo === undefined || repo.length === 0) {
      throw new ExtractError(`Missing repo id: pass --repo owner/name or set DESIGN_SYNC_REPO.`);
    }
    const commit = resolveCommit(values["commit"] as string | undefined, root);
    const generatedAt =
      (values["generated-at"] as string | undefined) ??
      process.env["DESIGN_SYNC_GENERATED_AT"] ??
      new Date().toISOString();

    // Discover sources.
    let tailwindPath = values["tailwind"] as string | undefined;
    if (tailwindPath !== undefined) {
      tailwindPath = path.resolve(root, tailwindPath);
      if (!fs.existsSync(tailwindPath)) throw new ExtractError(`Tailwind config not found: ${tailwindPath}`);
    } else {
      tailwindPath = TAILWIND_CANDIDATES.map((c) => path.join(root, c)).find((p) => fs.existsSync(p));
    }
    const cssFlag = values["css"] as string[] | undefined;
    const cssFiles =
      cssFlag !== undefined && cssFlag.length > 0
        ? cssFlag.map((c) => {
            const p = path.resolve(root, c);
            if (!fs.existsSync(p)) throw new ExtractError(`CSS file not found: ${p}`);
            return p;
          })
        : findCssFiles(path.join(root, "src"));

    if (tailwindPath === undefined && cssFiles.length === 0) {
      throw new ExtractError(
        `No token sources found in ${root}: expected a tailwind.config.(ts|js|mjs|cjs) and/or *.css files under src/ (or pass --tailwind / --css).`,
      );
    }

    // Extract: Tailwind first, CSS custom properties override (documented precedence).
    const tailwindTokens: Token[] =
      tailwindPath !== undefined ? tokensFromTailwindTheme(await loadTailwindTheme(tailwindPath)) : [];
    const decls: CssVarDeclaration[] = [];
    for (const file of cssFiles) {
      decls.push(...parseCssVarDeclarations(fs.readFileSync(file, "utf8"), path.relative(root, file)));
    }
    const cssTokens = tokensFromCssVars(decls);
    const tokens = mergeTokens(tailwindTokens, cssTokens);

    const layout = values["layout"] !== undefined ? readLayoutFile(path.resolve(String(values["layout"]))) : undefined;
    const artifact = buildArtifact({ repo, commit, generatedAt, tokens, layout });
    writeArtifactAtomically(outPath, artifact);
    process.stdout.write(`design-sync-extract: wrote ${outPath} (${tokens.length} tokens, commit ${commit.slice(0, 7)})\n`);
    return 0;
  } catch (err) {
    if (err instanceof ExtractError) {
      process.stderr.write(`design-sync-extract: error: ${err.message}\n`);
      return 1;
    }
    throw err;
  }
}
