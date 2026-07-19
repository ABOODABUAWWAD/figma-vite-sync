# Token naming convention — extractor → Figma (WVL-38)

How the token-extractor CLI (`design-sync-extract`) turns a Vite repo's token
sources into `tokens[]` entries of the design-sync artifact
([schema 1.0.0](./schema.md)), and how each token name maps to a Figma
variable/style name.

## The two name forms

| Form | Separator | Example | Used by |
|---|---|---|---|
| Artifact token `name` | `.` (dot) | `color.brand.primary` | `design-sync.json` `tokens[].name` |
| Figma variable/style name | `/` (slash) | `color/brand/primary` | Figma plugin when creating variables/styles |

The mapping is mechanical: **replace every `.` with `/`**
(`tokenNameToFigmaName` in `src/extractor/naming.ts`). The first segment
(`color`, `spacing`, `typography`) doubles as the Figma variable
collection / style-folder name.

## Sources and extraction rules

### CSS custom properties

Every `--…: …;` declaration in the scanned CSS files (default: all `*.css`
under `<root>/src`, sorted; override with `--css`) is inspected. **Every hyphen
in the property name is a namespace separator.** Recognized prefixes:

| CSS custom property | Token | Notes |
|---|---|---|
| `--color-brand-primary: #0f62fe` | `color.brand.primary` (color) | Value kept verbatim as a CSS color string. `var()`/`calc()` values are unresolvable → error. |
| `--spacing-lg: 2rem` (also `--space-…`) | `spacing.lg` (spacing) | Value normalized to px (see units below); original unit recorded. |
| `--typography-body-font-family` + `-font-size` + `-font-weight` + `-line-height` | `typography.body` (composite) | All four properties are required per group; a missing one is an error. |

Any other prefix (e.g. `--shadow-*`) is not a token source and is ignored.
Within CSS, the cascade applies: the **last** declaration of a property name
(files processed in sorted order) wins.

### Tailwind config (`theme` + `theme.extend`, extend wins)

The config is loaded via a controlled Node ESM import of the config module —
same trust level as running the repo's own build; **no shell execution**.
Auto-detected as `tailwind.config.(ts|js|mjs|cjs)` in `--root`, or passed via
`--tailwind`.

| Tailwind theme key | Token | Notes |
|---|---|---|
| `theme.colors.brand.primary` | `color.brand.primary` | Nested objects flatten with `.`; a `DEFAULT` key drops its segment (`colors.brand.DEFAULT` → `color.brand`). |
| `theme.spacing.md: "1rem"` | `spacing.md` | Normalized to px; numeric keys keep their name (`spacing.4`). |
| `theme.fontSize.base: ["1rem", { lineHeight, fontWeight }]` | `typography.base` | Emitted only when a line-height is present (tuple or options form); `fontWeight` defaults to **400** when omitted; `font_family` comes from `theme.fontFamily.sans`, else `.DEFAULT`, else the first key (first family in the stack, quotes stripped). Bare-string `fontSize` entries and configs without any `fontFamily` produce no typography composites. |

### Precedence across sources

Tailwind is extracted first, then CSS custom properties; **on a name
collision, the CSS custom property wins** (it is closest to the runtime
value).

## Unit normalization

- `px` → used as-is; `rem` → multiplied by the **16px base** (`REM_BASE_PX` in
  `src/extractor/units.ts`); bare numbers → treated as px.
- Line-height: unitless values are multipliers of that token's font size
  (`1.5` at 16px → 24); otherwise normal length rules.
- Font weight: number 100–900, or `normal` (400) / `bold` (700).
- Anything else — `calc()`, `var()`, `%`, `em`, keywords — is **unparseable**:
  the CLI exits non-zero with a message naming the property and file, and
  writes no artifact.

## Determinism, layout placeholder, composition

- `tokens[]` is sorted by name (code-unit order); output is byte-identical for
  unchanged input when `--commit` and `--generated-at` are pinned (flags or
  `DESIGN_SYNC_COMMIT` / `DESIGN_SYNC_GENERATED_AT` env; `GITHUB_SHA` is also
  honored for the commit, with `git rev-parse HEAD` as the local fallback).
- `layout` is a documented **placeholder** root frame
  (`layout-placeholder-root`, 0×0, no children) until the layout-mapper
  (WVL-39) output is composed in: pass `--layout <file>` with the mapper's
  root node JSON and the extractor embeds it instead — the artifact is
  re-stamped and re-validated as a whole.
- The artifact is validated with the shared `validateArtifact` before writing;
  writes go to a temp file in the target directory and are renamed into place
  (never a partial artifact).
