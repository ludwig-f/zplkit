import { matrixOf, round } from "./record.js";
import type { Mark, VectorLabel } from "./record.js";
import type { Path } from "./raster.js";

const pathData = (path: Path) =>
  path
    .map(
      (contour) =>
        `M${contour.map(([x, y]) => `${round(x)} ${round(y)}`).join("L")}Z`
    )
    .join("");

const markElements = ({ reverse, paints }: Mark) => {
  const elements = paints.map(({ path, color }) => {
    // In a reversed mark white flips what's underneath and black leaves it
    const black = reverse ? color === "W" : color === "B";
    return `<path d="${pathData(path)}" fill="${black ? "#000" : "#fff"}"/>`;
  });
  if (!reverse) return elements.join("\n");
  // Blended as one group, so parts that overlap don't flip back
  return `<g style="mix-blend-mode:difference;isolation:isolate">${elements.join(
    ""
  )}</g>`;
};

/** One label as an SVG document, in dots, sized in millimeters */
const toSvg = (label: VectorLabel): string => {
  const { widthMm, heightMm, dpmm, height, printWidth, offset } = label;
  const matrix = matrixOf(label);
  const white = '<rect width="100%" height="100%" fill="#fff"/>';
  const marks = label.marks.map(markElements).join("\n");

  // The inner <svg> clips to the print area without needing an id, which
  // would clash between labels on one page
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${round(
    widthMm
  )}mm" height="${round(heightMm)}mm" viewBox="0 0 ${round(
    widthMm * dpmm
  )} ${round(heightMm * dpmm)}">
${white}
<svg x="${offset}" width="${printWidth}" height="${height}" overflow="hidden" style="isolation:isolate">
${white}
${
  matrix ? `<g transform="matrix(${matrix.join(" ")})">\n${marks}\n</g>` : marks
}
</svg>
</svg>
`;
};

export { toSvg };
