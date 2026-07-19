import { describe, expect, it } from "vitest";
import { colorsEqual, parseCssColor } from "../../plugin/src/core/color.js";

describe("parseCssColor", () => {
  it("parses 6-digit hex", () => {
    expect(parseCssColor("#0f62fe")).toEqual({ r: 15 / 255, g: 98 / 255, b: 254 / 255, a: 1 });
  });

  it("parses 3-digit hex", () => {
    expect(parseCssColor("#fff")).toEqual({ r: 1, g: 1, b: 1, a: 1 });
  });

  it("parses 8-digit hex with alpha", () => {
    const c = parseCssColor("#00000080");
    expect(c).not.toBeNull();
    expect(c!.a).toBeCloseTo(128 / 255, 5);
  });

  it("parses 4-digit hex with alpha", () => {
    expect(parseCssColor("#000f")).toEqual({ r: 0, g: 0, b: 0, a: 1 });
  });

  it("parses rgb() and rgba()", () => {
    expect(parseCssColor("rgb(255, 0, 0)")).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(parseCssColor("rgba(255,255,255,1)")).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    expect(parseCssColor("rgba(0, 0, 0, 0.5)")).toEqual({ r: 0, g: 0, b: 0, a: 0.5 });
  });

  it("parses percentage channels", () => {
    expect(parseCssColor("rgb(100%, 0%, 50%)")).toEqual({ r: 1, g: 0, b: 0.5, a: 1 });
  });

  it("rejects unsupported forms", () => {
    expect(parseCssColor("hsl(0, 100%, 50%)")).toBeNull();
    expect(parseCssColor("var(--color-x)")).toBeNull();
    expect(parseCssColor("red-ish")).toBeNull();
    expect(parseCssColor("#12345")).toBeNull();
    expect(parseCssColor("rgb(1,2)")).toBeNull();
  });

  it("clamps out-of-range channels", () => {
    expect(parseCssColor("rgb(300, -5, 0)")).toEqual({ r: 1, g: 0, b: 0, a: 1 });
  });
});

describe("colorsEqual", () => {
  it("tolerates sub-epsilon drift, catches real differences", () => {
    const a = { r: 0.5, g: 0.5, b: 0.5, a: 1 };
    expect(colorsEqual(a, { ...a, r: 0.50005 })).toBe(true);
    expect(colorsEqual(a, { ...a, r: 0.51 })).toBe(false);
    expect(colorsEqual(a, { ...a, a: 0.9 })).toBe(false);
  });
});
