# Layout mapper: input manifest and stable node ids (WVL-39)

The layout-mapper CLI turns a declarative description of a Vite app's rendered
component tree into a `design-sync.json` artifact (schema `docs/schema.md`,
WVL-37). This document specifies its **input format** and the **stable-id
convention** the Figma plugin relies on for `pluginData` keying and idempotent
re-application (ADR-003 NFR).

## Running the mapper

```sh
npm run map:layout -- \
  --manifest layout.manifest.json \
  --out design-sync.json \
  --repo owner/figma-vite-sync \
  --commit <full-40-hex-git-sha> \
  [--tokens tokens.json] \
  [--generated-at 2026-07-19T00:00:00.000Z]
```

- Output is written **only after** the artifact passes the shared
  `validateArtifact` check, via temp-file-then-rename — a failing run exits
  non-zero with a readable message and never leaves a partial artifact.
- `--generated-at` and `--commit` are injectable so output is byte-for-byte
  reproducible (same inputs ⇒ same file, including `content_hash`).

### Composing with the token extractor (WVL-38)

The mapper owns `layout`; the token story owns `tokens`. By default the mapper
emits `"tokens": []`. To produce one combined artifact, pass the extractor's
token array (a JSON file containing the `tokens[]` value) via `--tokens`; the
mapper embeds it untouched and the shared validator checks the token shapes.

## Manifest format (version 1)

A JSON object:

```json
{
  "version": 1,
  "root": {
    "name": "App",
    "type": "frame",
    "component": { "file": "src/App.tsx", "export": "App" },
    "size": { "w": 1440, "h": 900 },
    "position": { "x": 0, "y": 0 },
    "children": [
      {
        "name": "Header",
        "key": "header",
        "size": { "w": 1440, "h": 64 },
        "children": [
          { "name": "Logo", "type": "text", "size": { "w": 120, "h": 32 }, "position": { "x": 24, "y": 16 } }
        ]
      }
    ]
  }
}
```

Node fields:

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | Layer name shown in Figma. |
| `size` | yes | `{ w, h }` rendered size in CSS px. |
| `position` | no | `{ x, y }` in CSS px relative to the parent; defaults to `{0, 0}`. |
| `type` | no | `frame` \| `component` \| `text`; defaults to `frame`. |
| `component` | no | `{ file, export }` source provenance; on the root it anchors the id path. |
| `key` | no | Explicit stable key (unique among siblings) — see rename semantics. |
| `children` | no | Child nodes; defaults to `[]`. Max depth 100. |

The manifest can be written by hand, generated from a component inventory, or
produced by a rendered-measurement harness — the mapper does not care, which
keeps mapping deterministic and unit-testable.

## Stable node ids

Every emitted node's `id` is derived from its **structural path** from the
root, never from anything about its siblings or other subtrees.

Per-node path segment:

1. `key` present → `key:<key>`
2. root node with `component` → `<file>#<export>` (e.g. `src/App.tsx#App`)
3. otherwise → `<slug(name)>@<index>` — lowercase alphanumeric slug of the
   node's own name plus its index among its siblings (e.g. `header@0`)

The node's path is its ancestors' segments plus its own, joined with `/`, e.g.
`src/App.tsx#App/key:header/logo@0`. The id is:

```
id = "n_" + sha256(path)[0..16)      // e.g. "n_3f9c0a1b2d4e5f60"
```

Uniqueness is enforced at map time (collision → hard error suggesting a `key`)
and again by the shared validator.

### Rename semantics (honest version)

- **Renaming node B never changes node A's id** when A is not a descendant of
  B: A's path contains only A's own segment and its ancestors' segments.
- **Renaming a node changes its own id** (and its descendants' ids), because
  its name is part of its segment — *unless* the node has an explicit `key`,
  which replaces the name-derived segment entirely. Give `key`s to nodes you
  expect to rename or move; a keyed node's id survives renames and sibling
  reordering (its ancestors' segments must still be stable).
- **Reordering siblings** changes the ids of un-keyed moved siblings (the
  `@index` part). Keyed nodes are immune.
- Changing the root `component.file`/`export` re-keys the whole tree (it is a
  different component); give the root a `key` to decouple ids from file moves.

The plugin stores each id in Figma `pluginData`; a stable id means re-running
sync updates the existing Figma node instead of recreating it.
