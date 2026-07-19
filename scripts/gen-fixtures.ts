/**
 * Regenerates tests/fixtures/valid.json with a correct content_hash.
 * Run from the project root: npx tsx scripts/gen-fixtures.ts
 * (Node-only script — the fixture generator is not part of the shared lib.)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { computeContentHash } from "../src/validate.js";
import { SCHEMA_VERSION } from "../src/types.js";

const artifact: Record<string, unknown> = {
  schema_version: SCHEMA_VERSION,
  source: {
    repo: "ABOODABUAWWAD/figma-vite-sync",
    commit: "0123456789abcdef0123456789abcdef01234567",
    generated_at: "2026-07-19T00:00:00Z",
  },
  content_hash: "",
  tokens: [
    { name: "color.brand.primary", type: "color", value: "#0f62fe" },
    { name: "color.surface.default", type: "color", value: "rgba(255,255,255,1)" },
    { name: "spacing.md", type: "spacing", value: 16, unit: "px" },
    { name: "spacing.lg", type: "spacing", value: 24, unit: "rem" },
    {
      name: "typography.body",
      type: "typography",
      value: { font_family: "Inter", font_size: 16, font_weight: 400, line_height: 24 },
    },
  ],
  layout: {
    id: "page.home",
    name: "Home",
    type: "frame",
    size: { w: 1440, h: 1024 },
    position: { x: 0, y: 0 },
    children: [
      {
        id: "page.home.header",
        name: "Header",
        type: "component",
        size: { w: 1440, h: 64 },
        position: { x: 0, y: 0 },
        children: [
          {
            id: "page.home.header.title",
            name: "Title",
            type: "text",
            size: { w: 200, h: 24 },
            position: { x: 24, y: 20 },
            children: [],
          },
        ],
      },
      {
        id: "page.home.hero",
        name: "Hero",
        type: "frame",
        size: { w: 1440, h: 480 },
        position: { x: 0, y: 64 },
        children: [],
      },
    ],
  },
};

artifact["content_hash"] = computeContentHash(artifact);

const dir = join(import.meta.dirname, "..", "tests", "fixtures");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "valid.json"), JSON.stringify(artifact, null, 2) + "\n");
console.log("wrote tests/fixtures/valid.json with content_hash", artifact["content_hash"]);
