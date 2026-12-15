import { describe, test, expect } from "vitest";
import { renderSvg } from "./index.js";

const size = { widthMm: 101.6, heightMm: 152.4, dpmm: 8 };

describe("renderSvg", () => {
  test("sizes the SVG in millimeters", async () => {
    const [svg] = await renderSvg("^XA^XZ", size);
    expect(svg).toContain(
      'width="101.6mm" height="152.4mm" viewBox="0 0 812.8 1219.2"'
    );
  });

  test("gives one SVG per different label", async () => {
    expect(await renderSvg("^XA^FDa^FS^PQ5^XZ^XA^XZ", size)).toHaveLength(2);
    expect(await renderSvg("", size)).toStrictEqual([]);
  });

  test("draws black and white paths", async () => {
    const [svg] = await renderSvg(
      "^XA^FO0,0^GB10,10,10^FS^FO2,2^GB4,4,4,W^FS^XZ",
      size
    );
    expect(svg).toContain('<path d="M0 0L10 0L10 10L0 10Z" fill="#000"/>');
    expect(svg).toContain('<path d="M2 2L6 2L6 6L2 6Z" fill="#fff"/>');
  });

  test("flips each reversed field as one group", async () => {
    const [svg] = await renderSvg(
      "^XA^LRY^FO0,0^FDab^FS^FO0,50^FDcd^FS^XZ",
      size
    );
    expect(svg.match(/mix-blend-mode:difference/g)).toHaveLength(2);
  });

  test("paints a reversed field's ink white, so blank label turns black", async () => {
    const [svg] = await renderSvg("^XA^FO0,0^FR^GB10,10,10^FS^XZ", size);
    expect(svg).toContain(
      '<g style="mix-blend-mode:difference;isolation:isolate"><path d="M0 0L10 0L10 10L0 10Z" fill="#fff"/></g>'
    );
  });

  test("clips to a narrow print width, centered", async () => {
    const [svg] = await renderSvg("^XA^PW400^FO390,0^GB50,10,10^FS^XZ", size);
    expect(svg).toContain('<svg x="206" width="400" height="1220"');
  });

  test("mirrors and turns the print area", async () => {
    const box = "^FO0,0^GB10,10,10^FS^XZ";
    const [mirrored] = await renderSvg(`^XA^PW400^PMY${box}`, size);
    expect(mirrored).toContain('transform="matrix(-1 0 0 1 400 0)"');
    const [inverted] = await renderSvg(`^XA^PW400^POI${box}`, size);
    expect(inverted).toContain('transform="matrix(-1 0 0 -1 400 1220)"');
    const [both] = await renderSvg(`^XA^PW400^PMY^POI${box}`, size);
    expect(both).toContain('transform="matrix(1 0 0 -1 0 1220)"');
  });
});
