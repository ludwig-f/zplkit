import { describe, test, expect } from "vitest";
import { pdfFile, svgFiles } from "./vector-export";

const options = { widthMm: 50, heightMm: 30, dpmm: 8 };

describe("vector export", () => {
  test("names one SVG after the label", async () => {
    const [file] = await svgFiles("^XA^XZ", options, "box");
    expect(file.filename).toBe("box.svg");
    expect(file.blob.type).toBe("image/svg+xml");
    expect(await file.blob.text()).toContain("<svg");
  });

  test("numbers several SVGs", async () => {
    const files = await svgFiles("^XA^XZ^XA^XZ", options, "box");
    expect(files.map((file) => file.filename)).toStrictEqual([
      "box-1.svg",
      "box-2.svg",
    ]);
  });

  test("puts every label in one PDF", async () => {
    const file = await pdfFile("^XA^XZ^XA^XZ", options, "box");
    expect(file.filename).toBe("box.pdf");
    expect(file.blob.type).toBe("application/pdf");
    expect(await file.blob.text()).toContain("/Count 2");
  });
});
