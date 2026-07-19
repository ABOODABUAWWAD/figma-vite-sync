import { describe, expect, it } from "vitest";
import { validateArtifact } from "../../src/validate.js";
import { emptyReport, isNoOp, planSync, recordLayoutOp, recordTokenOp } from "../../plugin/src/core/index.js";
import type { ExistingLayoutState, ExistingTokenState } from "../../plugin/src/core/types.js";
import fixture from "../fixtures/valid.json";

function validated() {
  const result = validateArtifact(fixture);
  if (!result.ok) throw new Error("fixture should validate");
  return result.artifact;
}

const emptyTokens: ExistingTokenState = { colorVariables: {}, floatVariables: {}, textStyles: {} };

describe("planSync (validate -> plan pipeline on the shared fixture)", () => {
  it("first run: everything is created; report reflects it", () => {
    const artifact = validated();
    const plan = planSync(artifact, emptyTokens, {});
    expect(plan.planErrors).toEqual([]);
    const report = emptyReport();
    plan.tokenOps.forEach((op) => recordTokenOp(report, op));
    plan.layoutOps.forEach((op) => recordLayoutOp(report, op));
    expect(report.created).toHaveLength(5 + 4); // 5 tokens + 4 layout nodes
    expect(report.updated).toEqual([]);
    expect(report.errors).toEqual([]);
    expect(isNoOp(report)).toBe(false);
  });

  it("second run against the applied state is a no-op (idempotency)", () => {
    const artifact = validated();
    const tokenState: ExistingTokenState = {
      colorVariables: {
        "color/brand/primary": { r: 15 / 255, g: 98 / 255, b: 254 / 255, a: 1 },
        "color/surface/default": { r: 1, g: 1, b: 1, a: 1 },
      },
      floatVariables: { "spacing/md": 16, "spacing/lg": 24 },
      textStyles: {
        "typography/body": { fontFamily: "Inter", fontStyle: "Regular", fontSize: 16, lineHeightPx: 24 },
      },
    };
    const layoutState: ExistingLayoutState = {};
    const walk = (node: typeof artifact.layout, parentId: string | null, index: number): void => {
      layoutState[node.id] = {
        id: node.id, name: node.name, parentId, index,
        x: node.position.x, y: node.position.y, w: node.size.w, h: node.size.h,
      };
      node.children.forEach((c, i) => walk(c, node.id, i));
    };
    walk(artifact.layout, null, 0);

    const plan = planSync(artifact, tokenState, layoutState);
    const report = emptyReport();
    plan.tokenOps.forEach((op) => recordTokenOp(report, op));
    plan.layoutOps.forEach((op) => recordLayoutOp(report, op));
    expect(report.skipped).toHaveLength(9);
    expect(isNoOp(report)).toBe(true);
  });

  it("invalid artifact is rejected by the shared lib before planning", () => {
    const result = validateArtifact({ ...fixture, content_hash: "0".repeat(64) });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]!.message).toContain("Content hash mismatch");
    }
  });
});
