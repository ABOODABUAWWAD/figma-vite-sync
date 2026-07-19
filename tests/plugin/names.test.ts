import { describe, expect, it } from "vitest";
import { fontWeightToStyle, tokenNameToFigmaName, tokenNameToVariableTarget } from "../../plugin/src/core/names.js";

describe("tokenNameToFigmaName", () => {
  it("maps dots to slashes per docs/token-naming.md", () => {
    expect(tokenNameToFigmaName("color.brand.primary")).toBe("color/brand/primary");
    expect(tokenNameToFigmaName("spacing.md")).toBe("spacing/md");
    expect(tokenNameToFigmaName("typography.body")).toBe("typography/body");
  });
});

describe("tokenNameToVariableTarget", () => {
  it("uses the first segment as the collection name", () => {
    expect(tokenNameToVariableTarget("color.brand.primary")).toEqual({
      collection: "color",
      variable: "brand/primary",
      full: "color/brand/primary",
    });
    expect(tokenNameToVariableTarget("spacing.4")).toEqual({
      collection: "spacing",
      variable: "4",
      full: "spacing/4",
    });
  });
});

describe("fontWeightToStyle", () => {
  it("maps standard weights", () => {
    expect(fontWeightToStyle(400)).toBe("Regular");
    expect(fontWeightToStyle(700)).toBe("Bold");
    expect(fontWeightToStyle(100)).toBe("Thin");
    expect(fontWeightToStyle(900)).toBe("Black");
  });

  it("snaps in-between weights to the nearest style", () => {
    expect(fontWeightToStyle(450)).toBe("Regular");
    expect(fontWeightToStyle(660)).toBe("Bold");
    expect(fontWeightToStyle(640)).toBe("Semi Bold");
  });
});
