/**
 * Extraction error type. Any ExtractError aborts the run: the CLI prints the
 * message to stderr, exits non-zero, and writes no artifact (ADR-003 NFR:
 * clear error surfacing, no partial output).
 */
export class ExtractError extends Error {
  override readonly name = "ExtractError";

  constructor(message: string) {
    super(message);
  }
}
