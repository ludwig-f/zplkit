import { describe, expect, test } from "vitest";
import { clampZoom, MAX_ZOOM, MIN_ZOOM, wheelZoom } from "./zoom";

describe("clampZoom", () => {
  test("keeps the zoom between the limits", () => {
    expect(clampZoom(100)).toBe(MAX_ZOOM);
    expect(clampZoom(0.001)).toBe(MIN_ZOOM);
    expect(clampZoom(2)).toBe(2);
  });
});

describe("wheelZoom", () => {
  test("scrolling up zooms in, down zooms out", () => {
    expect(wheelZoom(1, -10, 0)).toBeGreaterThan(1);
    expect(wheelZoom(1, 10, 0)).toBeLessThan(1);
  });

  test("a pinch step is gentle and a mouse notch is bigger", () => {
    const pinch = wheelZoom(1, -4, 0);
    const notch = wheelZoom(1, -100, 0);
    expect(pinch).toBeLessThan(1.05);
    expect(notch).toBeGreaterThan(pinch);
  });

  test("a line-based wheel counts lines as 16 px", () => {
    expect(wheelZoom(1, -3, 1)).toBeCloseTo(wheelZoom(1, -48, 0), 10);
  });

  test("zooming in then out by the same delta returns to the start", () => {
    expect(wheelZoom(wheelZoom(1.5, -30, 0), 30, 0)).toBeCloseTo(1.5, 10);
  });

  test("stays within the limits", () => {
    expect(wheelZoom(MAX_ZOOM, -500, 0)).toBe(MAX_ZOOM);
    expect(wheelZoom(MIN_ZOOM, 500, 0)).toBe(MIN_ZOOM);
  });
});
