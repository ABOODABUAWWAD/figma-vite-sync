# CI publish step — design-sync.json (WVL-41)

How a Vite repo publishes its `design-sync.json` artifact on every merge to
`main`, so the **Weavlon Sync** Figma plugin can fetch it over HTTPS. This repo
doubles as the reference implementation: see
[`.github/workflows/design-sync-publish.yml`](../.github/workflows/design-sync-publish.yml).

## What the pipeline does

All logic lives in `scripts/ci-publish.mjs` (core: `src/ci/publish.ts`), so it
is locally testable — the workflow YAML only calls it and commits the result.

1. **layout-mapper** (WVL-39): reads the layout manifest
   (`docs/layout-ids.md` format) and builds the layout tree.
2. **token-extractor** (WVL-38): reads the Vite repo's token sources
   (Tailwind config and/or CSS custom properties) and embeds the layout tree
   via `--layout`, producing the combined artifact.
3. **Shared-lib validation** (WVL-37): `validateArtifact` runs as an explicit
   final gate on the combined artifact.
4. **Publish**: only after all of the above succeed, the artifact is written
   to the publish path and the workflow commits it to `main` under
   `design-sync/`.

Failure at any step exits non-zero with a human-readable message, fails the
build, and publishes **nothing** (the commit step is only reached on success;
a previously published artifact is never clobbered by a failed run).

The step is fully unattended: no prompts, and **no Figma token is needed** for
the core publish path. `source.repo` / `source.commit` come from
`GITHUB_REPOSITORY` / `GITHUB_SHA` automatically.

## Wiring it into a consuming Vite repo

1. Copy into your Vite repo:
   - `.github/workflows/design-sync-publish.yml`
   - `scripts/ci-publish.mjs` and `scripts/ci-verify-figma.mjs`
   - the pipeline sources (`src/ci/`, `src/extractor/`, `src/mapper/`,
     `src/validate.ts` + deps) — or depend on this package once it is
     published to a registry.
2. Write your layout manifest (e.g. `design/layout.manifest.json`, format in
   `docs/layout-ids.md`).
3. Point the build step at your inputs:

   ```yaml
   - name: Build and validate design-sync artifact
     run: >
       node scripts/ci-publish.mjs
       --root .
       --manifest design/layout.manifest.json
       --out design-sync/design-sync.json
   ```

   | Input | Meaning | Default |
   |---|---|---|
   | `--root` | Vite repo root scanned for token sources (auto-detects `tailwind.config.*` and `src/**/*.css`) | cwd |
   | `--manifest` | layout manifest JSON (component manifest) | required |
   | `--out` | publish path | required |
   | `--repo` / `--commit` | artifact `source` fields | `GITHUB_REPOSITORY` / `GITHUB_SHA` |
   | `--generated-at` | pin for byte-identical reruns | now |

   (In this reference repo the workflow points `--root` and `--manifest` at
   the test fixtures, since the repo itself is not a Vite app.)
4. The workflow needs `permissions: contents: write` and keeps
   `paths-ignore: ["design-sync/**"]` plus `[skip ci]` on the publish commit
   so it never re-triggers itself.

### Local dry run

```sh
node scripts/ci-publish.mjs \
  --root tests/extractor/fixtures/sample-vite \
  --manifest tests/mapper/fixtures/sample-app.manifest.json \
  --out /tmp/design-sync.json \
  --repo owner/name --commit $(git rev-parse HEAD)
```

## Plugin-side URL

The artifact is committed to `main` at `design-sync/design-sync.json`, so the
URL to paste into the Weavlon Sync plugin (see `plugin/README.md`) is:

```
https://raw.githubusercontent.com/<owner>/<repo>/main/design-sync/design-sync.json
```

e.g. for this repo:
`https://raw.githubusercontent.com/ABOODABUAWWAD/figma-vite-sync/main/design-sync/design-sync.json`

Note: raw.githubusercontent.com only works for public repos (the plugin can
send an optional Bearer token for private endpoints; GitHub raw does not
accept plugin-friendly auth for private repos — use GitHub Pages or another
HTTPS host in that case, matching the plugin's allowed domains:
`raw.githubusercontent.com` and `*.github.io`).

## Optional Figma reachability check

If the `FIGMA_TOKEN` secret and `FIGMA_FILE_KEY` repo variable are set, a
post-publish step runs `scripts/ci-verify-figma.mjs`, which GETs
`https://api.figma.com/v1/files/:key` as a reachability check. The token is
passed via env only, sent in the `X-Figma-Token` header, and never appears in
command lines, logs, or error output (Actions additionally masks the secret).
Absent token → the step is skipped entirely; core publish never needs it.
