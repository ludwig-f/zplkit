import { describe, test, expect } from "vitest";
import { unzlibSync } from "fflate";
import { renderPdf } from "./index.js";

const size = { widthMm: 101.6, heightMm: 152.4, dpmm: 8 };

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

/** Every stream in the file, inflated, in order */
const streams = (bytes: Uint8Array) =>
  [...text(bytes).matchAll(/\/Length (\d+) >>\nstream\n/g)].map((match) => {
    const start = match.index! + match[0].length;
    return text(unzlibSync(bytes.subarray(start, start + Number(match[1]))));
  });

describe("renderPdf", () => {
  test("has a page per different label, at the label's size", async () => {
    const pdf = text(await renderPdf("^XA^FDa^FS^PQ5^XZ^XA^XZ", size));
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("/Count 2");
    expect(pdf).toContain("/MediaBox [0 0 288 432]");
  });

  test("points every xref entry at its object", async () => {
    const pdf = text(await renderPdf("^XA^FO0,0^FR^GB10,10,10^FS^XZ", size));
    const xref = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(xref, xref + 4)).toBe("xref");
    const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n/gm)];
    expect(offsets.length).toBeGreaterThan(4);
    offsets.forEach(([, offset], i) =>
      expect(pdf.slice(Number(offset)).startsWith(`${i + 1} 0 obj`)).toBe(true)
    );
  });

  test("draws paths in dots", async () => {
    const bytes = await renderPdf("^XA^FO0,0^GB10,10,10^FS^XZ", size);
    expect(streams(bytes)[0]).toContain(
      "0 g\n0 0 m\n10 0 l\n10 10 l\n0 10 l\nh\nf"
    );
  });

  test("flips each reversed field as one transparency group", async () => {
    const pdf = text(
      await renderPdf("^XA^LRY^FO0,0^FDab^FS^FO0,50^FDcd^FS^XZ", size)
    );
    expect(pdf).toContain("/BM /Difference");
    expect(pdf.match(/\/Subtype \/Form/g)).toHaveLength(2);
  });

  test("paints a reversed field's ink white, so blank label turns black", async () => {
    const bytes = await renderPdf("^XA^FO0,0^FR^GB10,10,10^FS^XZ", size);
    expect(streams(bytes).join("")).toContain("1 g\n0 0 m\n10 0 l");
  });

  test("clips to a narrow print width", async () => {
    const bytes = await renderPdf("^XA^PW400^FO390,0^GB50,10,10^FS^XZ", size);
    expect(streams(bytes)[0]).toContain("206 0 400 1220 re\nW n");
  });

  test("mirrors the print area", async () => {
    const bytes = await renderPdf("^XA^PW400^PMY^FO0,0^GB10,10,10^FS^XZ", size);
    expect(streams(bytes)[0]).toContain("-1 0 0 1 400 0 cm");
  });

  test("says so when there's no label to print", async () => {
    await expect(renderPdf("", size)).rejects.toThrow("prints no labels");
  });
});
