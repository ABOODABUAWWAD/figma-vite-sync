#!/usr/bin/env node
// Thin bin wrapper for the token-extractor CLI (WVL-38).
// Registers the tsx ESM loader so the TypeScript sources run directly.
import { register } from "tsx/esm/api";

register();
const { main } = await import("../src/extractor/cli.ts");
process.exit(await main(process.argv.slice(2)));
