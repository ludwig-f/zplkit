import { describe, expect, test } from "vitest";
import type { TextChange } from "@zplkit/core/internal";
import { designFor } from "./fields";
import { setOption } from "./option-edits";
import type { OptionId } from "./options";

const options = { widthMm: 50, heightMm: 25, dpmm: 8 };

/** Apply changes from the end, so earlier offsets stay valid */
const apply = (zpl: string, changes: TextChange[]): string =>
  [...changes]
    .sort((a, b) => b.from - a.from)
    .reduce(
      (text, c) => text.slice(0, c.from) + c.insert + text.slice(c.to),
      zpl
    );

/** Set an option on a label's field, and give the ZPL that results */
const edit = (
  zpl: string,
  id: OptionId,
  value: string | number | boolean,
  label = 0,
  index = 0
): string => {
  const design = designFor(zpl, options);
  const { key } = design.labels[label].fields[index];
  return apply(zpl, setOption(design, key, label, id, value));
};

describe("setOption text", () => {
  const zpl = "^XA^FO10,10^A0N,30,30^FDHi^FS^XZ";

  test("contents change only the data", () => {
    expect(edit(zpl, "contents", "Hello")).toBe(
      "^XA^FO10,10^A0N,30,30^FDHello^FS^XZ"
    );
  });

  test("contents with ^ or ~ are written with ^FH and hex escapes", () => {
    expect(edit(zpl, "contents", "A^B")).toBe(
      "^XA^FO10,10^A0N,30,30^FH^FDA_5EB^FS^XZ"
    );
    expect(edit(zpl, "contents", "~x_")).toBe(
      "^XA^FO10,10^A0N,30,30^FH^FD_7Ex_5F^FS^XZ"
    );
  });

  test("contents that are the same change nothing", () => {
    const design = designFor(zpl, options);
    const { key } = design.labels[0].fields[0];
    expect(setOption(design, key, 0, "contents", "Hi")).toEqual([]);
    expect(setOption(design, key, 0, "contents", "Ho")).toHaveLength(1);
  });

  test("^FH contents are never rewritten", () => {
    const fh = "^XA^FO10,10^A0N,30,30^FH^FDA_5EB^FS^XZ";
    const design = designFor(fh, options);
    const { key } = design.labels[0].fields[0];
    expect(setOption(design, key, 0, "contents", "new")).toEqual([]);
  });

  test("height, width, rotation and font edit the field's own ^A", () => {
    expect(edit(zpl, "height", 60)).toBe("^XA^FO10,10^A0N,60,30^FDHi^FS^XZ");
    expect(edit(zpl, "width", 45)).toBe("^XA^FO10,10^A0N,30,45^FDHi^FS^XZ");
    expect(edit(zpl, "rotation", "R")).toBe("^XA^FO10,10^A0R,30,30^FDHi^FS^XZ");
    expect(edit(zpl, "font", "B")).toBe("^XA^FO10,10^ABN,30,30^FDHi^FS^XZ");
  });

  test("a height or width is at least 10 dots", () => {
    expect(edit(zpl, "height", 4)).toBe("^XA^FO10,10^A0N,10,30^FDHi^FS^XZ");
  });

  test("a field with no ^A gets its own, and ^CF stays for the others", () => {
    const cf = "^XA^CF0,30^FO10,10^FDHi^FS^FO10,50^FDYo^FS^XZ";
    expect(edit(cf, "height", 60)).toBe(
      "^XA^CF0,30^FO10,10^A0N,60,30^FDHi^FS^FO10,50^FDYo^FS^XZ"
    );
  });

  test("a new ^A goes after ^FH when the field has one", () => {
    const fh = "^XA^CF0,30^FO10,10^FH^FDA_5EB^FS^XZ";
    expect(edit(fh, "rotation", "R")).toBe(
      "^XA^CF0,30^FO10,10^FH^A0R,30,30^FDA_5EB^FS^XZ"
    );
  });

  test("x and y set the position as written", () => {
    expect(edit(zpl, "x", 50)).toBe("^XA^FO50,10^A0N,30,30^FDHi^FS^XZ");
    expect(edit(zpl, "y", 5)).toBe("^XA^FO10,5^A0N,30,30^FDHi^FS^XZ");
  });

  test("x and y are in dots and written in ^MU units", () => {
    const mm = "^XA^MUM^FO2,2^A0N,4,4^FDHi^FS^XZ";
    // 40 dots is 5 mm at 8 dots per mm
    expect(edit(mm, "x", 40)).toBe("^XA^MUM^FO5,2^A0N,4,4^FDHi^FS^XZ");
    expect(edit(mm, "height", 80)).toBe("^XA^MUM^FO2,2^A0N,10,4^FDHi^FS^XZ");
  });

  test("a text block runs from the field to the label's right edge", () => {
    // The label is 400 dots wide
    expect(edit(zpl, "block", true)).toBe(
      "^XA^FO10,10^A0N,30,30^FB390,1,0,L^FDHi^FS^XZ"
    );
  });

  test("turning a text block off removes it", () => {
    const block = "^XA^FO10,10^A0N,30,30^FB390,1,0,L^FDHi^FS^XZ";
    expect(edit(block, "block", false)).toBe(zpl);
  });
});
