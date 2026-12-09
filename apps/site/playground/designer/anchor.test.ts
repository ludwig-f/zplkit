import { describe, expect, test } from "vitest";
import { anchorPopover } from "./anchor";

const view = { x: 0, y: 0, width: 1000, height: 700 };
const size = { width: 280, height: 400 };

/** Whether two rects overlap */
const overlaps = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

describe("anchorPopover", () => {
  test("sits to the right of the field, level with its top", () => {
    const field = { x: 100, y: 120, width: 200, height: 40 };
    expect(anchorPopover(field, size, view, 12)).toEqual({ x: 312, y: 120 });
  });

  test("goes to the left when the right has no room", () => {
    const field = { x: 650, y: 120, width: 200, height: 40 };
    expect(anchorPopover(field, size, view, 12)).toEqual({
      x: 650 - 12 - 280,
      y: 120,
    });
  });

  test("goes below when neither side has room", () => {
    const narrow = { x: 0, y: 0, width: 400, height: 700 };
    const field = { x: 60, y: 40, width: 280, height: 40 };
    const at = anchorPopover(field, size, narrow, 12);
    expect(at.y).toBe(40 + 40 + 12);
    expect(at.x).toBeGreaterThanOrEqual(0);
    expect(at.x + size.width).toBeLessThanOrEqual(400);
  });

  test("goes above when below is cut off too", () => {
    const narrow = { x: 0, y: 0, width: 400, height: 700 };
    const field = { x: 60, y: 600, width: 280, height: 40 };
    const at = anchorPopover(field, size, narrow, 12);
    expect(at.y).toBe(600 - 12 - 400);
  });

  test("slides up to stay inside the view", () => {
    const field = { x: 100, y: 600, width: 200, height: 40 };
    expect(anchorPopover(field, size, view, 12).y).toBe(700 - 400);
  });

  test("stays inside a view that is scrolled away from the origin", () => {
    const scrolled = { x: 300, y: 500, width: 600, height: 500 };
    const field = { x: 400, y: 700, width: 100, height: 40 };
    const at = anchorPopover(field, { width: 280, height: 300 }, scrolled, 12);
    expect(at.x).toBeGreaterThanOrEqual(300);
    expect(at.y).toBeGreaterThanOrEqual(500);
    expect(at.x + 280).toBeLessThanOrEqual(900);
    expect(at.y + 300).toBeLessThanOrEqual(1000);
  });

  test("a popover taller than the view starts at the view's top", () => {
    const field = { x: 100, y: 300, width: 200, height: 40 };
    const short = { x: 0, y: 50, width: 1000, height: 300 };
    expect(anchorPopover(field, size, short, 12).y).toBe(50);
  });

  test("never covers the field when a side has room", () => {
    for (const x of [0, 200, 400, 700, 900]) {
      for (const y of [0, 250, 600]) {
        const field = { x, y, width: 90, height: 60 };
        const at = anchorPopover(field, size, view, 12);
        expect(overlaps({ ...at, ...size }, field)).toBe(false);
      }
    }
  });

  test("the field itself being larger than the view still gives a spot in the view", () => {
    const field = { x: -200, y: -200, width: 2000, height: 2000 };
    const at = anchorPopover(field, size, view, 12);
    expect(at.x).toBeGreaterThanOrEqual(0);
    expect(at.x + size.width).toBeLessThanOrEqual(1000);
    expect(at.y).toBeGreaterThanOrEqual(0);
  });

  test("a field scrolled out of view leaves the popover at the view's edge", () => {
    const inside = (at: { x: number; y: number }) =>
      at.x >= view.x &&
      at.x + size.width <= view.x + view.width &&
      at.y >= view.y &&
      at.y + size.height <= view.y + view.height;
    for (const field of [
      { x: -900, y: 100, width: 200, height: 40 },
      { x: 1500, y: 100, width: 200, height: 40 },
      { x: 100, y: -900, width: 200, height: 40 },
      { x: 100, y: 1800, width: 200, height: 40 },
    ]) {
      expect(inside(anchorPopover(field, size, view, 12))).toBe(true);
    }
  });
});
