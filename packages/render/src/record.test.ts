import { describe, test, expect } from "vitest";
import { Raster, fillPath } from "./raster.js";
import { renderLabels } from "./render.js";
import { recordLabels } from "./record.js";
import type { VectorLabel } from "./record.js";

const size = { widthMm: 50, heightMm: 30, dpmm: 8 };

/** Draw a recording back into dots, the way a vector viewer would */
const replay = (label: VectorLabel): Raster => {
  const { width, height, printWidth, offset } = label;
  const printed = new Raster(printWidth, height, "center");
  for (const { reverse, paints } of label.marks) {
    const target = reverse ? new Raster(printWidth, height, "center") : printed;
    for (const { path, color, dropouts } of paints) {
      fillPath(target, path, color, { dropouts });
    }
    if (!reverse) continue;
    target.ink.forEach((m, i) => {
      if (m > 0) printed.ink[i] += m * (1 - 2 * printed.ink[i]);
    });
  }
  if (label.mirrored) {
    for (let y = 0; y < height; y++) {
      printed.ink.subarray(y * printWidth, (y + 1) * printWidth).reverse();
    }
  }
  if (label.inverted) printed.ink.reverse();
  const raster = new Raster(width, height, "center");
  for (let y = 0; y < height; y++) {
    raster.ink.set(
      printed.ink.subarray(y * printWidth, (y + 1) * printWidth),
      y * width + offset
    );
  }
  return raster;
};

const samples = {
  text: "^XA^FO20,20^A0N,40,40^FDHello gjpq^FS^FO20,80^ADN,36,20^FDBitmap^FS^FO380,20^A0R,30,30^FDTurned^FS^XZ",
  justified: "^XA^FO380,20,1^A0N,30,30^FDRight^FS^FO380,80,1^GB80,40,4^FS^XZ",
  shapes:
    "^XA^FO10,10^GB200,100,6,B,4^FS^FO230,10^GC90,5^FS^FO10,130^GE150,80,4^FS^FO200,130^GD90,80,6,B,R^FS^FO30,30^GB60,60,60,W^FS^XZ",
  barcodes:
    "^XA^FO20,20^BY2^BCN,60,Y,N,N^FD123456^FS^FO20,120^BQN,2,4^FDMA,zplkit^FS^FO200,120^BXN,5,200^FDmatrix^FS^XZ",
  graphic:
    "^XA^FO20,20^GFA,8,8,2,F0F00F0FAAAA5555^FS^FO60,20^XGR:NONE.GRF,3,3^FS^XZ",
  magnified:
    "~DGR:A.GRF,4,2,F00F5AA5^XA^FO20,20^XGR:A.GRF,5,3^FS^FO390,230^XGR:A.GRF,5,3^FS^XZ",
  reversed:
    "^XA^FO0,0^GB300,100,100^FS^FO20,20^FR^A0N,60,60^FDReverse^FS^FO20,130^FR^A0N,60,60^FDBlank^FS^FO20,60^FR^BY2^BCN,60,Y,N,N^FD42^FS^XZ",
  labelReverse: "^XA^LRY^FO0,0^GB300,100,100^FS^FO20,20^A0N,60,60^FDLR^FS^XZ",
  turned:
    "^XA^PW300^PMY^POI^FO10,10^A0N,40,40^FDMirror^FS^FO250,100^GB100,40,40^FS^XZ",
  unsupported: "^XA^FO20,20^B4N,20^FDnope^FS^XZ",
};

describe("recordLabels", () => {
  test.each(Object.entries(samples))(
    "replaying %s gives the PNG's dots",
    (_, zpl) => {
      const expected = renderLabels(zpl, size);
      const recorded = recordLabels(zpl, size).map(replay);
      expect(recorded).toHaveLength(expected.length);
      recorded.forEach((raster, i) =>
        expect(raster.ink).toStrictEqual(expected[i].ink)
      );
    }
  );

  test("records a reversed field as one mark", () => {
    const [label] = recordLabels(samples.reversed, size);
    expect(label.marks.filter((mark) => mark.reverse)).toHaveLength(3);
  });

  test("merges the modules of a matrix code into one path", () => {
    const [label] = recordLabels("^XA^FO20,20^BQN,2,4^FDMA,zplkit^FS^XZ", size);
    expect(label.marks[0].paints).toHaveLength(1);
  });

  test("keeps the hole in a box", () => {
    const [label] = recordLabels("^XA^FO0,0^GB50,50,5^FS^XZ", size);
    expect(replay(label).ink[25 * label.width + 25]).toBe(0);
  });

  test("gives no labels for ZPL that prints none", () => {
    expect(recordLabels("^FO10,10", size)).toStrictEqual([]);
  });
});
