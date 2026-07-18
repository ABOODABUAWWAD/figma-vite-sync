import { describe, expect, it } from "vitest";
import { computeContentHash, validateArtifact } from "../src/index.js";
import type { ValidationError } from "../src/index.js";
import validFixture from "./fixtures/valid.json";
import badVersion from "./fixtures/invalid-bad-version.json";
import malformedVersion from "./fixtures/invalid-malformed-version.json";
import missingFields from "./fixtures/invalid-missing-fields.json";
import hashMismatch from "./fixtures/invalid-hash-mismatch.json";

function errorsOf(json: unknown): ValidationError[] {
  const result = validateArtifact(json);
  expect(result.ok).toBe(false);
  return result.ok ? [] : result.errors;
}

describe("validateArtifact — valid fixture", () => {
  it("accepts the valid sample artifact", () => {
    const result = validateArtifact(validFixture);
    expect(result).toMatchObject({ ok: true });
    if (result.ok) {
      expect(result.artifact.schema_version).toBe("1.0.0");
      expect(result.artifact.tokens).toHaveLength(5);
      expect(result.artifact.layout.children).toHaveLength(2);
    }
  });

  it("fixture content_hash matches computeContentHash (producer/consumer agree)", () => {
    expect(computeContentHash(validFixture as Record<string, unknown>)).toBe(
      (validFixture as { content_hash: string }).content_hash,
    );
  });

  it("accepts any 1.x version (minor/patch are non-breaking)", () => {
    const art: Record<string, unknown> = { ...(validFixture as object), schema_version: "1.7.3" };
    art["content_hash"] = computeContentHash(art);
    expect(validateArtifact(art).ok).toBe(true);
  });
});

describe("validateArtifact — schema_version rejection", () => {
  it("rejects an unsupported major version with a distinct error", () => {
    const errors = errorsOf(badVersion);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code: "unsupported_schema_version", path: "schema_version" });
    expect(errors[0]?.message).toContain('"2.0.0"');
    expect(errors[0]?.message).toContain("major version 1");
  });

  it("rejects a malformed (non-semver) version string", () => {
    const errors = errorsOf(malformedVersion);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.code).toBe("unsupported_schema_version");
    expect(errors[0]?.message).toContain("v1-latest");
  });

  it("reports a missing schema_version as a missing required field", () => {
    const { schema_version: _drop, ...rest } = validFixture as Record<string, unknown>;
    const errors = errorsOf(rest);
    expect(errors[0]).toMatchObject({ code: "missing_required_field", path: "schema_version" });
  });
});

describe("validateArtifact — missing required fields", () => {
  it("collects every missing field with its JSON path", () => {
    const errors = errorsOf(missingFields);
    const paths = errors.map((e) => e.path);
    expect(paths).toContain("source.commit");
    expect(paths).toContain("tokens[0].name");
    expect(paths).toContain("tokens[2].unit");
    expect(paths).toContain("layout.size");
    expect(paths).toContain("layout.children[0].children[0].position");
    for (const e of errors) expect(e.code).toBe("missing_required_field");
  });

  it("messages are human-readable and name the field", () => {
    const errors = errorsOf(missingFields);
    const commit = errors.find((e) => e.path === "source.commit");
    expect(commit?.message).toMatch(/Missing required field: source\.commit/);
    expect(commit?.message).toMatch(/git commit SHA/);
  });

  it("rejects wrong field types as invalid_field", () => {
    const art = JSON.parse(JSON.stringify(validFixture)) as Record<string, unknown>;
    (art["tokens"] as unknown[])[2] = { name: "spacing.md", type: "spacing", value: "16px", unit: "px" };
    const errors = errorsOf(art);
    expect(errors[0]).toMatchObject({ code: "invalid_field", path: "tokens[2].value" });
  });

  it("rejects duplicate layout node ids", () => {
    const art = JSON.parse(JSON.stringify(validFixture)) as {
      layout: { children: { id: string }[] };
    } & Record<string, unknown>;
    const secondChild = art.layout.children[1];
    if (secondChild === undefined) throw new Error("fixture shape changed");
    secondChild.id = "page.home.header";
    const errors = errorsOf(art);
    expect(errors[0]?.code).toBe("invalid_field");
    expect(errors[0]?.message).toContain('Duplicate layout node id "page.home.header"');
  });
});

describe("validateArtifact — content hash", () => {
  it("rejects a structurally valid artifact whose hash does not match", () => {
    const errors = errorsOf(hashMismatch);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code: "content_hash_mismatch", path: "content_hash" });
    expect(errors[0]?.message).toContain("Content hash mismatch");
    expect(errors[0]?.message).toContain("0".repeat(64));
  });

  it("rejects any payload edit after stamping (tamper detection)", () => {
    const art = JSON.parse(JSON.stringify(validFixture)) as {
      tokens: { value: unknown }[];
    } & Record<string, unknown>;
    const first = art.tokens[0];
    if (first === undefined) throw new Error("fixture shape changed");
    first.value = "#ff0000";
    const errors = errorsOf(art);
    expect(errors[0]?.code).toBe("content_hash_mismatch");
  });

  it("supports an injected hasher", () => {
    let called = 0;
    const result = validateArtifact(validFixture, {
      hasher: (bytes) => {
        called++;
        // Deliberately wrong output: proves the injected hasher is used.
        void bytes;
        return "f".repeat(64);
      },
    });
    expect(called).toBe(1);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]?.code).toBe("content_hash_mismatch");
  });
});

describe("validateArtifact — non-object input", () => {
  it.each([null, 42, "artifact", [1, 2, 3], true])("rejects %j", (input) => {
    const errors = errorsOf(input);
    expect(errors[0]?.code).toBe("not_an_object");
    expect(errors[0]?.message).toContain("Artifact must be a JSON object");
  });
});
