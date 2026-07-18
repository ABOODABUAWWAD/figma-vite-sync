# Figma-Vite Design Sync

Repo-published design-sync artifact + Figma plugin (ADR-003)

| | |
|---|---|
| id | `figma-vite-sync` |
| owning team | eng |
| status | active |
| source | WVL-36 |
| created | 2026-07-18 |

> A Weavlon project. Work is tracked on the board (cards reference this id);
> durable knowledge lives in the KB. See `knowledge://engineering/overview` → ADR-002.

## Contents

- `schema/design-sync.schema.json` — JSON Schema (draft 2020-12) for the versioned
  `design-sync.json` sync artifact (schema 1.0.0).
- `docs/schema.md` — human-readable schema documentation (versioning policy,
  content-hash canonicalization, tokens, layout tree).
- `src/` — `@weavlon/design-sync-schema`: shared, runtime-agnostic TypeScript
  validation library (`validateArtifact`, `computeContentHash`, pure-JS sha256).
  No Node-only APIs — importable by the repo CLIs, CI, and the Figma plugin build.
- `tests/` — vitest suite + fixtures (`tests/fixtures/valid.json` and the
  `invalid-*` set). Run: `npm install && npm test && npm run typecheck`.

Upcoming components per ADR-003: token-extractor, layout-mapper, figma-plugin
("Weavlon Sync"), ci-step.
