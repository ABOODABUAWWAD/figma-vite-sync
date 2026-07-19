import { describe, expect, it } from "vitest";
import type { Token } from "../../src/types.js";
import { planTokens } from "../../plugin/src/core/tokenPlan.js";
import type { ExistingTokenState } from "../../plugin/src/core/types.js";

const tokens: Token[] = [
  { name: "color.brand.primary", type: "color", value: "#0f62fe" },
  { name: "spacing.md", type: "spacing", value: 16, unit: "px" },
  {
    name: "typography.body",
    type: "typography",
    value: { font_family: "Inter", font_size: 16, font_weight: 400, line_height: 24 },
  },
];

const empty: ExistingTokenState = { colorVariables: {}, floatVariables: {}, textStyles: {} };

/** State exactly matching `tokens` after one successful apply. */
const applied: ExistingTokenState = {
  colorVariables: { "color/brand/primary": { r: 15 / 255, g: 98 / 255, b: 254 / 255, a: 1 } },
  floatVariables: { "spacing/md": 16 },
  textStyles: {
    "typography/body": { fontFamily: "Inter", fontStyle: "Regular", fontSize: 16, lineHeightPx: 24 },
  },
};

describe("planTokens", () => {
  it("creates everything against an empty file", () => {
    const plan = planTokens(tokens, empty);
    expect(plan.errors).toEqual([]);
    expect(plan.ops.map((o) => o.kind)).toEqual([
      "create-color-variable",
      "create-float-variable",
      "create-text-style",
    ]);
  });

  it("is idempotent: unchanged state yields only skips (zero mutations)", () => {
    const plan = planTokens(tokens, applied);
    expect(plan.errors).toEqual([]);
    expect(plan.ops.every((o) => o.kind === "skip-token")).toBe(true);
    expect(plan.ops).toHaveLength(3);
  });

  it("updates only what changed", () => {
    const drifted: ExistingTokenState = {
      ...applied,
      floatVariables: { "spacing/md": 20 },
    };
    const plan = planTokens(tokens, drifted);
    const kinds = plan.ops.map((o) => o.kind);
    expect(kinds).toEqual(["skip-token", "update-float-variable", "skip-token"]);
  });

  it("updates a text style when the weight (font style) changes", () => {
    const bolded: Token[] = [
      {
        name: "typography.body",
        type: "typography",
        value: { font_family: "Inter", font_size: 16, font_weight: 700, line_height: 24 },
      },
    ];
    const plan = planTokens(bolded, applied);
    expect(plan.ops[0]).toMatchObject({
      kind: "update-text-style",
      name: "typography/body",
      style: { fontStyle: "Bold" },
    });
  });

  it("reports unparseable colors as plan errors without emitting an op", () => {
    const bad: Token[] = [{ name: "color.x", type: "color", value: "hsl(1,2%,3%)" }];
    const plan = planTokens(bad, empty);
    expect(plan.ops).toEqual([]);
    expect(plan.errors).toHaveLength(1);
    expect(plan.errors[0]).toContain("color.x");
  });

  it("names variables per convention: collection = first segment", () => {
    const plan = planTokens([tokens[0]!], empty);
    expect(plan.ops[0]).toMatchObject({
      target: { collection: "color", variable: "brand/primary", full: "color/brand/primary" },
    });
  });
});
