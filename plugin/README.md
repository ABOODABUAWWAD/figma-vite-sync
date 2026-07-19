# Weavlon Sync — Figma plugin (WVL-40)

Pulls a `design-sync.json` artifact (schema WVL-37) from an HTTPS endpoint and
applies it to the current Figma file: tokens become local variables/text
styles, the layout tree becomes frames on a **dedicated page** — designer
pages are never touched.

## Build

```sh
npm install          # repo root
npm run build:plugin # -> plugin/dist/main.js + plugin/dist/ui.html
```

## Install in Figma (desktop app)

1. Figma desktop → any design file → menu → **Plugins → Development →
   Import plugin from manifest…**
2. Pick `plugin/manifest.json` in this repo (build first — `dist/` must exist).
3. Run **Plugins → Development → Weavlon Sync**.

## Use

1. Enter the HTTPS artifact URL (e.g. a `raw.githubusercontent.com` link to
   the CI-produced `design-sync.json`) and press **Save settings**.
2. Optional (private endpoints): enter a **read-only** token. It is stored
   only via `figma.clientStorage`, sent only as an `Authorization: Bearer`
   header, and never displayed, logged, or written to any file/node. The UI
   only ever shows *whether* a token is stored; **Forget token** deletes it.
3. Press **Sync now**. The artifact is validated with the shared WVL-37
   library **before any mutation** — an invalid artifact aborts with the
   validator's messages and zero changes.
4. Every run ends with a report: **created / updated / deleted / skipped /
   errors**. On any apply error the run stops immediately and the report
   lists exactly what was changed before the failure.

## Allowed domains (`networkAccess`)

Figma only permits requests to domains listed in `manifest.json` →
`networkAccess.allowedDomains`. Defaults:
`https://raw.githubusercontent.com` and `https://*.github.io`.
Hosting the artifact elsewhere? Add your origin (e.g.
`https://artifacts.example.com`) to that array and re-import the manifest.
Keep the list minimal — it is the plugin's network sandbox.

## What gets written where

| Artifact | Figma | Naming (docs/token-naming.md) |
|---|---|---|
| `color.*` tokens | COLOR variables in collection `color` | dots → slashes (`color/brand/primary`) |
| `spacing.*` tokens | FLOAT variables (px) in collection `spacing` | `spacing/md` |
| `typography.*` tokens | local text styles | `typography/body`; weight → nearest style name |
| `layout` tree | frames on the page **🔁 Weavlon Sync** | node name from the artifact |

Node identity: each created frame stores the artifact's stable node id
(docs/layout-ids.md) in `pluginData` key `weavlonId` (artifact node type in
`weavlonType`). Only nodes carrying `weavlonId` on the sync page are ever
read, updated, or deleted; everything else — including manual additions to
the sync page — is ignored.

## Idempotency & performance

The run is **plan-then-apply**: the adapter snapshots existing managed
variables/styles/nodes, the pure core (`plugin/src/core/`) computes a
diff-before-write plan, and only the diff is executed. Re-running with an
unchanged artifact produces a pure-skip plan — zero mutations (unit-tested
in `tests/plugin/`). Performance for the ~500-node / 5 MB target: one
snapshot pass, one plan pass, then only changed nodes are touched (no
per-node reads during apply); fonts are loaded once per family/style. A
no-change re-run does no writes at all, so cost scales with the diff, not
the artifact.

## Architecture / testing

- `plugin/src/core/` — pure, `figma`-free: color parsing, name mapping,
  token plan, layout plan, report accumulation. Unit-tested with vitest
  (`tests/plugin/`) against the shared fixture artifacts.
- `plugin/src/main.ts` — thin adapter: fetch, validate (shared lib),
  snapshot, execute ops, post report to the UI.
- `plugin/src/ui/` — iframe UI (single inlined HTML at build time).

The Figma runtime cannot run headless, so the adapter is verified manually
via the steps above; all decision logic is covered by the unit suite.
