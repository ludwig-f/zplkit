/**
 * What a label draws, as filled paths instead of dots, for writing it as
 * vectors
 */
import { justified, prepare, trace } from "./render.js";
import type { Element } from "./layout.js";
import type { RenderOptions } from "./render.js";
import type { Color, Fill, Path, Point } from "./raster.js";

type Paint = { path: Path; color: Color; dropouts: boolean };

/** What one element drew. A reversed mark flips what's under its ink. */
type Mark = { reverse: boolean; paints: Paint[] };

type VectorLabel = {
  widthMm: number;
  heightMm: number;
  dpmm: number;
  /** Whole dots, as in the PNG */
  width: number;
  height: number;
  /** The print area marks are drawn in, and how far from the left it sits */
  printWidth: number;
  offset: number;
  mirrored: boolean;
  inverted: boolean;
  /** In drawing order */
  marks: Mark[];
};

type Bitmap = Extract<Element, { kind: "bitmap" }>;

/** A bitmap's black dots, as one rectangle for each run of them in a row */
const bitmapPath = (element: Bitmap): Path => {
  const {
    x,
    y,
    bytes,
    bytesPerRow,
    rows,
    magnificationX: mx,
    magnificationY: my,
  } = element;
  const path: Point[][] = [];
  const bits = bytesPerRow * 8;
  for (let row = 0; row < rows; row++) {
    const set = (bit: number) =>
      (bytes[row * bytesPerRow + (bit >> 3)] >> (7 - (bit & 7))) & 1;
    for (let bit = 0; bit < bits; bit++) {
      if (!set(bit)) continue;
      const start = bit;
      while (bit + 1 < bits && set(bit + 1)) bit++;
      const left = x + start * mx;
      const right = x + (bit + 1) * mx;
      const top = y + row * my;
      path.push([
        [left, top],
        [right, top],
        [right, top + my],
        [left, top + my],
      ]);
    }
  }
  return path;
};

/** Whether a path is one rectangle with level and upright sides */
const isRectangle = (path: Path) =>
  path.length === 1 &&
  path[0].length === 4 &&
  path[0].every(([x, y], i) => {
    const [nextX, nextY] = path[0][(i + 1) % 4];
    return Math.abs(x - nextX) < 1e-6 || Math.abs(y - nextY) < 1e-6;
  });

/** A contour wound clockwise on screen, so overlapping ones add up */
const clockwise = (contour: readonly Point[]): readonly Point[] => {
  let area = 0;
  contour.forEach(([x, y], i) => {
    const [nextX, nextY] = contour[(i + 1) % contour.length];
    area += x * nextY - nextX * y;
  });
  return area < 0 ? [...contour].reverse() : contour;
};

/**
 * Collect paints, joining rectangles of one color that follow each other,
 * like barcode modules, into one path: viewers show hairlines between
 * shapes that are filled one at a time. Paths with several contours stay as
 * they are, because their directions cut holes.
 */
const recorder = (): { fill: Fill; paints: Paint[] } => {
  const paints: Paint[] = [];
  let rectangles: { contours: (readonly Point[])[]; color: Color } | undefined;

  const fill: Fill = (path, color, options) => {
    const dropouts = options?.dropouts ?? false;
    if (dropouts || !isRectangle(path)) {
      rectangles = undefined;
      if (path.length) paints.push({ path, color, dropouts });
      return;
    }
    if (rectangles?.color !== color) {
      rectangles = { contours: [], color };
      paints.push({ path: rectangles.contours, color, dropouts });
    }
    rectangles.contours.push(clockwise(path[0]));
  };

  return { fill, paints };
};

/** A number as written into a vector file */
const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * The transform [a b c d e f] that mirrors or turns the print area, if the
 * label does either
 */
const matrixOf = ({
  mirrored,
  inverted,
  printWidth,
  height,
}: VectorLabel): number[] | undefined => {
  if (mirrored && inverted) return [1, 0, 0, -1, 0, height];
  if (mirrored) return [-1, 0, 0, 1, printWidth, 0];
  if (inverted) return [-1, 0, 0, -1, printWidth, height];
  return undefined;
};

/** Lay out each label like `renderLabels()`, keeping the paths it draws */
const recordLabels = (
  zpl: string,
  options: Omit<RenderOptions, "antialias">
): VectorLabel[] => {
  const { widthMm, heightMm, dpmm } = options;
  const { width, height, labels } = prepare(zpl, options);

  return labels.map((label) => {
    const printWidth = Math.min(width, label.printWidth ?? width);
    const area = { width: printWidth, height, sampling: "center" as const };

    const marks = label.elements.map((given): Mark => {
      const element = justified(given, area, dpmm);
      const reverse = element.reverse ?? false;
      const { fill, paints } = recorder();
      // A reversed element's ink is a mask, drawn as if it were black
      if (element.kind === "bitmap") fill(bitmapPath(element), "B");
      else trace(fill, element, dpmm, "B");
      return { reverse, paints };
    });

    return {
      widthMm,
      heightMm,
      dpmm,
      width,
      height,
      printWidth,
      offset: Math.floor((width - printWidth) / 2),
      mirrored: label.mirrored ?? false,
      inverted: label.inverted ?? false,
      marks,
    };
  });
};

export type { Paint, Mark, VectorLabel };
export { bitmapPath, matrixOf, recordLabels, round };
