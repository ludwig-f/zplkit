/** The viewer's SVG and PDF downloads */
import type { VectorOptions } from "@zplkit/render";

type Download = { filename: string; blob: Blob };

/** An SVG file for each label */
const svgFiles = async (
  zpl: string,
  options: VectorOptions,
  name: string
): Promise<Download[]> => {
  const { renderSvg } = await import("@zplkit/render");
  const labels = await renderSvg(zpl, options);
  return labels.map((svg, index) => ({
    filename: labels.length === 1 ? `${name}.svg` : `${name}-${index + 1}.svg`,
    blob: new Blob([svg], { type: "image/svg+xml" }),
  }));
};

/** One PDF with a page for each label */
const pdfFile = async (
  zpl: string,
  options: VectorOptions,
  name: string
): Promise<Download> => {
  const { renderPdf } = await import("@zplkit/render");
  const pdf = await renderPdf(zpl, options);
  return {
    filename: `${name}.pdf`,
    blob: new Blob([pdf as BlobPart], { type: "application/pdf" }),
  };
};

export type { Download };
export { svgFiles, pdfFile };
