#!/usr/bin/env node
/**
 * Optional post-publish Figma reachability check (WVL-41).
 *
 * GET https://api.figma.com/v1/files/:key with the token in a header only.
 * The token is read from env (FIGMA_TOKEN) and is never printed, never put
 * on a command line, and never included in error output.
 *
 * Exit codes: 0 = reachable or check skipped (no token), 1 = check failed.
 */

const token = process.env.FIGMA_TOKEN;
const fileKey = process.env.FIGMA_FILE_KEY;

if (token === undefined || token.length === 0) {
  process.stdout.write("ci-verify-figma: FIGMA_TOKEN not set — skipping reachability check.\n");
  process.exit(0);
}
if (fileKey === undefined || fileKey.length === 0) {
  process.stderr.write("ci-verify-figma: FIGMA_TOKEN is set but FIGMA_FILE_KEY is not — cannot verify.\n");
  process.exit(1);
}

try {
  const res = await fetch(`https://api.figma.com/v1/files/${encodeURIComponent(fileKey)}`, {
    headers: { "X-Figma-Token": token },
  });
  if (!res.ok) {
    // Never echo the token; status + file key only.
    process.stderr.write(`ci-verify-figma: Figma API returned HTTP ${res.status} for file ${fileKey}.\n`);
    process.exit(1);
  }
  process.stdout.write(`ci-verify-figma: Figma file ${fileKey} is reachable (HTTP ${res.status}).\n`);
  process.exit(0);
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`ci-verify-figma: request failed: ${message}\n`);
  process.exit(1);
}
