# design-sync.json — artifact schema (1.0.0)

The sync artifact is the contract at the center of the Figma-Vite Design Sync
pipeline (ADR-003, `knowledge://engineering/overview`):

- **Producers** — the repo-side CLIs (`token-extractor`, `layout-mapper`) and the
  CI step, which generate, stamp, and publish `design-sync.json`.
- **Consumer** — the "Weavlon Sync" Figma plugin, which fetches the artifact,
  **validates it before any mutation** (NFR: no partial corruption), diffs, and
  applies.

Machine-readable definition: [`schema/design-sync.schema.json`](../schema/design-sync.schema.json)
(JSON Schema draft 2020-12). Shared validation library: `src/` (`validateArtifact`).

## Versioning

`schema_version` is a semver string; this document describes **1.0.0**.

- **Major** bump — breaking shape change. Consumers reject any artifact whose
  major differs from the one they support (`SUPPORTED_SCHEMA_MAJOR = 1`).
- **Minor/patch** — additive or clarifying; consumers accept any `1.x.y`.

## Top-level shape

| Field | Type | Description |
|---|---|---|
| `schema_version` | string (semver) | Schema version, e.g. `"1.0.0"`. Required. |
| `source` | object | Provenance: `repo` (e.g. `"owner/name"`), `commit` (full 40-char git SHA), `generated_at` (ISO-8601). Required. |
| `content_hash` | string (64 hex) | Integrity hash, see below. Required. |
| `tokens` | array | Normalized design tokens. Required (may be empty). |
| `layout` | object | Root node of the layout tree. Required. |

Unknown top-level fields are rejected by the JSON Schema (`additionalProperties: false`);
the TypeScript validator focuses on required-field, type, and integrity checks.

## `content_hash`

`content_hash` is the lowercase-hex **SHA-256 over the canonical JSON form of the
artifact object with `content_hash` removed**, encoded as UTF-8.

Canonical JSON (see `src/canonicalize.ts`, RFC 8785-inspired):

1. Object keys sorted lexicographically (code-unit order), recursively.
2. No whitespace.
3. Arrays keep their order.
4. Strings/numbers serialized as by `JSON.stringify`; non-finite numbers forbidden.
5. `undefined`-valued keys dropped.

Producers stamp artifacts with `computeContentHash(artifact)`. Consumers must
verify the hash before applying anything to the Figma file; a mismatch means the
artifact was corrupted or tampered with in transit and must not be applied.

## `tokens[]`

Each token has a stable, unique `name` (dot-namespaced, e.g. `color.brand.primary`
— this name drives the token → Figma variable/style naming convention) and a
`type` of `color | spacing | typography`, plus type-specific fields:

- **color** — `value`: CSS color string (`"#0f62fe"`, `"rgba(0,0,0,0.5)"`).
- **spacing** — `value`: number in CSS px; `unit`: original source unit (`"px"`, `"rem"`).
- **typography** — `value`: object `{ font_family: string, font_size: number,
  font_weight: number, line_height: number }` (sizes in CSS px, weight 100–900).

## `layout`

A tree of nodes. Each node:

| Field | Type | Description |
|---|---|---|
| `id` | string | **Stable across runs and unique within the artifact.** The plugin stores it in node `pluginData` and diffs by it (idempotency NFR). |
| `name` | string | Layer name shown in Figma. |
| `type` | `frame \| component \| text` | Node kind. |
| `size` | `{ w, h }` | CSS px. |
| `position` | `{ x, y }` | CSS px, relative to the **parent** node. |
| `children` | node[] | Nested nodes (empty array for leaves). |

Maximum supported depth: 100.

## Validation library

```ts
import { validateArtifact, computeContentHash, SCHEMA_VERSION } from "@weavlon/design-sync-schema";

const result = validateArtifact(JSON.parse(text));
if (result.ok) {
  result.artifact; // typed DesignSyncArtifact
} else {
  result.errors;   // [{ code, path, message }]
}
```

- Runtime-agnostic: no Node-only APIs on the validate path; sha256 is a bundled
  pure-JS implementation (`src/sha256.ts`) and can be replaced via
  `validateArtifact(json, { hasher })` (e.g. Node `crypto` for speed).
- Distinct, human-readable errors with machine-readable codes:
  - `unsupported_schema_version` — wrong/malformed `schema_version` (checked first; fails fast).
  - `missing_required_field` / `invalid_field` — structural problems, all collected in one pass, each with a JSON path.
  - `content_hash_mismatch` — checked last, only once the structure is sound.
  - `not_an_object` — the input is not a JSON object at all.

## Example

See [`tests/fixtures/valid.json`](../tests/fixtures/valid.json) for a complete,
correctly hashed sample artifact, and `tests/fixtures/invalid-*.json` for the
rejection cases covered by the test suite.
