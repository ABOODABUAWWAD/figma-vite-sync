/**
 * @weavlon/design-sync-schema — public entry point.
 *
 * Shared by the repo-side CLIs (token-extractor, layout-mapper, ci-step)
 * and the Figma plugin. Keep this module runtime-agnostic.
 */

export {
  SCHEMA_VERSION,
  SUPPORTED_SCHEMA_MAJOR,
} from "./types.js";
export type {
  ArtifactSource,
  ColorToken,
  DesignSyncArtifact,
  LayoutNode,
  LayoutNodeType,
  Sha256Hex,
  SpacingToken,
  Token,
  TokenType,
  TypographyToken,
  ValidationError,
  ValidationErrorCode,
  ValidationResult,
} from "./types.js";
export { canonicalize } from "./canonicalize.js";
export { sha256Hex, sha256HexOfString, utf8Encode } from "./sha256.js";
export { computeContentHash, validateArtifact } from "./validate.js";
export type { ValidateOptions } from "./validate.js";
