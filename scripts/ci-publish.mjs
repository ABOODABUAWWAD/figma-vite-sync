#!/usr/bin/env node
// Thin bin wrapper for the CI publish pipeline (WVL-41).
// Registers the tsx ESM loader so the TypeScript sources run directly.
import { register } from "tsx/esm/api";

register();
const { runCiPublish } = await import("../src/ci/publish.ts");
process.exit(
  await runCiPublish(process.argv.slice(2), {
    log: (line) => process.stdout.write(line + "\n"),
    error: (line) => process.stderr.write(line + "\n"),
  }),
);
