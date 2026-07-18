/**
 * Canonical JSON serialization for content hashing (RFC 8785-inspired,
 * simplified for our data domain: plain JSON with finite numbers).
 *
 * Rules: object keys sorted lexicographically (code-unit order), no
 * whitespace, arrays in order, strings via JSON.stringify escaping,
 * numbers via JSON.stringify (our schema forbids NaN/Infinity anyway).
 *
 * Producers and consumers must both use this exact form so content
 * hashes match across Node CLIs and the Figma plugin.
 */

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export function canonicalize(value: unknown): string {
  if (value === null) return "null";
  const t = typeof value;
  if (t === "string" || t === "boolean") return JSON.stringify(value);
  if (t === "number") {
    if (!Number.isFinite(value as number)) {
      throw new Error("canonicalize: non-finite numbers are not allowed");
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map((v) => canonicalize(v)).join(",") + "]";
  }
  if (t === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    const parts = keys
      .filter((k) => obj[k] !== undefined)
      .map((k) => JSON.stringify(k) + ":" + canonicalize(obj[k]));
    return "{" + parts.join(",") + "}";
  }
  throw new Error(`canonicalize: unsupported value type "${t}"`);
}
