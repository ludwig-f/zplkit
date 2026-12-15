/**
 * Labels as a PDF, written by hand: the little it needs is paths in black
 * and white, clipping, and a blend mode for reverse printing
 */
import { zlibSync } from "fflate";
import { matrixOf, round } from "./record.js";
import type { Mark, VectorLabel } from "./record.js";

/** PDF's unit, 1/72 inch, in a millimeter */
const POINTS_PER_MM = 72 / 25.4;

const ascii = (text: string) => new TextEncoder().encode(text);

const concat = (parts: Uint8Array[]) => {
  const bytes = new Uint8Array(
    parts.reduce((length, part) => length + part.length, 0)
  );
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
};

/** A compressed stream object, with extra entries for its dictionary */
const stream = (content: string, entries = "") => {
  const data = zlibSync(ascii(content));
  return concat([
    ascii(
      `<< ${entries}/Filter /FlateDecode /Length ${data.length} >>\nstream\n`
    ),
    data,
    ascii("\nendstream"),
  ]);
};

/** The operators that fill a mark's paths */
const operators = ({ reverse, paints }: Mark) =>
  paints
    .map(({ path, color }) => {
      // In a reversed mark white flips what's underneath and black leaves it
      const black = reverse ? color === "W" : color === "B";
      const contours = path.map(
        (contour) =>
          contour
            .map(([x, y], i) => `${round(x)} ${round(y)} ${i ? "l" : "m"}\n`)
            .join("") + "h\n"
      );
      // f fills by winding, like the raster
      return `${black ? 0 : 1} g\n${contours.join("")}f\n`;
    })
    .join("");

/** One page per label, at the label's size */
const toPdf = (labels: VectorLabel[]): Uint8Array => {
  // Object n is objects[n - 1]
  const objects: Uint8Array[] = [];
  const reserve = () => objects.push(new Uint8Array());
  const set = (id: number, body: string | Uint8Array) => {
    objects[id - 1] = typeof body === "string" ? ascii(body) : body;
  };
  const add = (body: string | Uint8Array) => {
    const id = reserve();
    set(id, body);
    return id;
  };

  const catalog = reserve();
  const tree = reserve();
  const difference = add("<< /Type /ExtGState /BM /Difference >>");
  set(catalog, `<< /Type /Catalog /Pages ${tree} 0 R >>`);

  const pages = labels.map((label) => {
    const { widthMm, heightMm, dpmm, height, printWidth, offset } = label;
    const width = round(widthMm * POINTS_PER_MM);
    const pageHeight = round(heightMm * POINTS_PER_MM);
    const scale = Number((POINTS_PER_MM / dpmm).toFixed(8));
    const matrix = matrixOf(label);
    const forms: number[] = [];

    const marks = label.marks.map((mark) => {
      if (!mark.reverse) return operators(mark);
      // A group of its own, blended as a whole, so parts that overlap don't
      // flip back
      forms.push(
        add(
          stream(
            operators(mark),
            `/Type /XObject /Subtype /Form /BBox [0 0 ${printWidth} ${height}] /Resources << >> /Group << /S /Transparency /I true /CS /DeviceGray >> `
          )
        )
      );
      return `q\n/Diff gs\n/F${forms.length - 1} Do\nQ\n`;
    });

    const content = add(
      stream(
        [
          // Draw in dots from the top left
          `${scale} 0 0 ${-scale} 0 ${pageHeight} cm\n`,
          // White behind everything, for reverse printing to flip
          `1 g\n0 0 ${round(widthMm * dpmm)} ${round(heightMm * dpmm)} re\nf\n`,
          `${offset} 0 ${printWidth} ${height} re\nW n\n`,
          `1 0 0 1 ${offset} 0 cm\n`,
          matrix ? `${matrix.join(" ")} cm\n` : "",
          ...marks,
        ].join("")
      )
    );

    const xobjects = forms.map((id, i) => `/F${i} ${id} 0 R`).join(" ");
    return add(
      `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${width} ${pageHeight}] /Contents ${content} 0 R /Group << /S /Transparency /CS /DeviceGray >> /Resources << /ExtGState << /Diff ${difference} 0 R >> /XObject << ${xobjects} >> >> >>`
    );
  });

  set(
    tree,
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages
      .map((id) => `${id} 0 R`)
      .join(" ")}] >>`
  );

  // The bytes after % mark the file as binary
  const parts = [
    concat([
      ascii("%PDF-1.4\n%"),
      new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 10]),
    ]),
  ];
  let at = parts[0].length;
  const offsets = objects.map((body, i) => {
    const object = concat([
      ascii(`${i + 1} 0 obj\n`),
      body,
      ascii("\nendobj\n"),
    ]);
    parts.push(object);
    const start = at;
    at += object.length;
    return start;
  });
  const entries = offsets.map(
    (offset) => `${String(offset).padStart(10, "0")} 00000 n \n`
  );
  parts.push(
    ascii(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries.join(
        ""
      )}trailer\n<< /Size ${
        objects.length + 1
      } /Root ${catalog} 0 R >>\nstartxref\n${at}\n%%EOF\n`
    )
  );
  return concat(parts);
};

export { toPdf };
