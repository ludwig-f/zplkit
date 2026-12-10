import { describe, expect, test } from "vitest";
import type { TextChange } from "@zplkit/core/internal";
import { designFor } from "./fields";
import { replaceRaw, setOption } from "./option-edits";
import { panelOf, type OptionId } from "./options";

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

  test("escapes other than the ones it writes are never rewritten", () => {
    const fh = "^XA^FO10,10^A0N,30,30^FH^FDcaf_C3_A9^FS^XZ";
    const design = designFor(fh, options);
    const { key } = design.labels[0].fields[0];
    expect(setOption(design, key, 0, "contents", "new")).toEqual([]);
  });

  test("typing ^ then more keeps one ^FH and re-escapes the data", () => {
    const first = edit(zpl, "contents", "H^");
    expect(first).toBe("^XA^FO10,10^A0N,30,30^FH^FDH_5E^FS^XZ");
    const second = edit(first, "contents", "H^i");
    expect(second).toBe("^XA^FO10,10^A0N,30,30^FH^FDH_5Ei^FS^XZ");
    // Under ^FH an underscore is escaped too
    expect(edit(second, "contents", "H^i_")).toBe(
      "^XA^FO10,10^A0N,30,30^FH^FDH_5Ei_5F^FS^XZ"
    );
    expect(edit(second, "contents", "Hi")).toBe(
      "^XA^FO10,10^A0N,30,30^FH^FDHi^FS^XZ"
    );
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

  test("changing a bitmap font field keeps the width the printer drew", () => {
    // ^CFA,30 draws 15 wide; writing 30 would make the text twice as wide
    const cf = "^XA^CFA,30^FO10,10^FDHi^FS^XZ";
    expect(edit(cf, "rotation", "R")).toBe(
      "^XA^CFA,30^FO10,10^AAR,30,15^FDHi^FS^XZ"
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

describe("setOption Code 128", () => {
  const zpl = "^XA^FO10,10^BCN,60^FD1^FS^XZ";

  test("bar height", () => {
    expect(edit(zpl, "barHeight", 100)).toBe("^XA^FO10,10^BCN,100^FD1^FS^XZ");
  });

  test("text line none, below and above", () => {
    expect(edit(zpl, "textLine", "above")).toBe(
      "^XA^FO10,10^BCN,60,Y,Y^FD1^FS^XZ"
    );
    expect(edit(zpl, "textLine", "below")).toBe(
      "^XA^FO10,10^BCN,60,Y,N^FD1^FS^XZ"
    );
    expect(edit(zpl, "textLine", "none")).toBe(
      "^XA^FO10,10^BCN,60,N^FD1^FS^XZ"
    );
  });

  test("check digit and rotation", () => {
    expect(edit(zpl, "checkDigit", true)).toBe(
      "^XA^FO10,10^BCN,60,,,Y^FD1^FS^XZ"
    );
    expect(edit(zpl, "rotation", "R")).toBe("^XA^FO10,10^BCR,60^FD1^FS^XZ");
  });

  test("data is escaped like contents", () => {
    expect(edit(zpl, "data", "A^B")).toBe(
      "^XA^FO10,10^BCN,60^FH^FDA_5EB^FS^XZ"
    );
  });

  test("bar width gives the field its own ^BY and later barcodes keep theirs", () => {
    const two = "^XA^BY3^FO10,10^BCN,60^FD1^FS^FO10,100^BCN,60^FD2^FS^XZ";
    const changed = edit(two, "barWidth", 4);
    expect(changed).toBe(
      "^XA^BY3^FO10,10^BY4^BCN,60^FD1^FS^BY3,3,10^FO10,100^BCN,60^FD2^FS^XZ"
    );
    // Designed again, the first is 4 wide and the second still 3
    const design = designFor(changed, options);
    const [first, second] = design.labels[0].fields;
    const width = (field: typeof first) =>
      panelOf(design, field, 0, []).options.find((o) => o.id === "barWidth")
        ?.value;
    expect([width(first), width(second)]).toEqual([4, 3]);
  });

  test("bar width edits the field's own ^BY, and keeps later barcodes as they were", () => {
    expect(edit("^XA^FO10,10^BY2^BCN,60^FD1^FS^XZ", "barWidth", 4)).toBe(
      "^XA^FO10,10^BY4^BCN,60^FD1^FS^XZ"
    );
    const own = "^XA^FO10,10^BY2,2.5^BCN,60^FD1^FS^FO10,100^BCN,60^FD2^FS^XZ";
    expect(edit(own, "barWidth", 4)).toBe(
      "^XA^FO10,10^BY4,2.5^BCN,60^FD1^FS^BY2,2.5,10^FO10,100^BCN,60^FD2^FS^XZ"
    );
  });

  test("no ^BY is added after the field when the next barcode has its own", () => {
    const zpl2 = "^XA^FO1,1^BCN,60^FD1^FS^BY5^FO1,100^BCN,60^FD2^FS^XZ";
    expect(edit(zpl2, "barWidth", 4)).toBe(
      "^XA^FO1,1^BY4^BCN,60^FD1^FS^BY5^FO1,100^BCN,60^FD2^FS^XZ"
    );
  });
});

describe("setOption QR code", () => {
  const zpl = "^XA^FO10,10^BQN,2,4^FDQA,old^FS^XZ";

  test("data keeps the recovery prefix", () => {
    expect(edit(zpl, "data", "new")).toBe("^XA^FO10,10^BQN,2,4^FDQA,new^FS^XZ");
  });

  test("recovery changes the first letter of the data", () => {
    expect(edit(zpl, "recovery", "H")).toBe(
      "^XA^FO10,10^BQN,2,4^FDHA,old^FS^XZ"
    );
  });

  test("magnification", () => {
    expect(edit(zpl, "magnification", 6)).toBe(
      "^XA^FO10,10^BQN,2,6^FDQA,old^FS^XZ"
    );
    expect(edit("^XA^FO10,10^BQN^FDQA,old^FS^XZ", "magnification", 6)).toBe(
      "^XA^FO10,10^BQN,2,6^FDQA,old^FS^XZ"
    );
  });

  test("a recovery or data edit refuses data without a prefix", () => {
    const bare = "^XA^FO10,10^BQN,2,4^FDold^FS^XZ";
    expect(edit(bare, "data", "new")).toBe(bare);
    expect(edit(bare, "recovery", "H")).toBe(bare);
  });
});

describe("setOption box", () => {
  const zpl = "^XA^FO10,10^GB100,50,3^FS^XZ";

  test("size, line, color and corners", () => {
    expect(edit(zpl, "boxWidth", 200)).toBe("^XA^FO10,10^GB200,50,3^FS^XZ");
    expect(edit(zpl, "boxHeight", 80)).toBe("^XA^FO10,10^GB100,80,3^FS^XZ");
    expect(edit(zpl, "thickness", 5)).toBe("^XA^FO10,10^GB100,50,5^FS^XZ");
    expect(edit(zpl, "color", "W")).toBe("^XA^FO10,10^GB100,50,3,W^FS^XZ");
    expect(edit(zpl, "rounding", 3)).toBe("^XA^FO10,10^GB100,50,3,,3^FS^XZ");
  });

  test("rounding stays between 0 and 8", () => {
    expect(edit(zpl, "rounding", 12)).toBe("^XA^FO10,10^GB100,50,3,,8^FS^XZ");
  });

  test("sizes are in dots and written in ^MU units", () => {
    const mm = "^XA^MUM^FO1,1^GB10,5,1^FS^XZ";
    expect(edit(mm, "boxWidth", 160)).toBe("^XA^MUM^FO1,1^GB20,5,1^FS^XZ");
  });
});

describe("setOption stored formats", () => {
  const zpl =
    "^XA^DFR:BOX.ZPL^FS^FO10,10^A0N,30^FN1^FS^XZ" +
    "^XA^XFR:BOX.ZPL^FN1^FDa^FS^XZ^XA^XFR:BOX.ZPL^FN1^FDb^FS^XZ";

  test("contents change the data of the label it's on, and no other", () => {
    expect(edit(zpl, "contents", "New", 1)).toBe(
      zpl.replace("^FN1^FDb", "^FN1^FDNew")
    );
    expect(edit(zpl, "contents", "New", 0)).toBe(
      zpl.replace("^FN1^FDa", "^FN1^FDNew")
    );
  });

  test("size changes the one written format, so every label", () => {
    expect(edit(zpl, "height", 50, 1)).toBe(zpl.replace("^A0N,30", "^A0N,50"));
  });
});

describe("replaceRaw", () => {
  const zpl = "^XA\n^FO10,10^B4N,10^FDx^FS\n^FO50,50^GB10,10,1^FS\n^XZ";
  const design = designFor(zpl, options);
  const raw = design.labels[0].fields[0];

  test("replaces the field's text and nothing else", () => {
    expect(
      apply(zpl, replaceRaw(design, raw.key, "^FO10,10^B4N,12^FDy^FS"))
    ).toBe("^XA\n^FO10,10^B4N,12^FDy^FS\n^FO50,50^GB10,10,1^FS\n^XZ");
  });

  test("the same text changes nothing", () => {
    expect(replaceRaw(design, raw.key, "^FO10,10^B4N,10^FDx^FS")).toEqual([]);
  });

  test("refuses text that ends or starts a label, or changes the prefix or delimiter", () => {
    for (const bad of [
      "^FO10,10^FDx^FS^XZ",
      "^XA^FO10,10^FDx^FS",
      "^CC+^FO10,10^FDx^FS",
      "^CD;^FO10,10^FDx^FS",
      "~CT+^FO10,10^FDx^FS",
    ]) {
      expect(replaceRaw(design, raw.key, bad)).toEqual([]);
    }
  });

  test("refuses ZPL that has a different delimiter already", () => {
    const delimited = "^XA^CD;^FO10,10^B4N,10^FDx^FS^XZ";
    const d = designFor(delimited, options);
    expect(replaceRaw(d, d.labels[0].fields[0].key, "^FO1,1^FDx^FS")).toEqual(
      []
    );
  });

  test("refuses a field written in pieces, like one in a stored format", () => {
    const stored =
      "^XA^DFR:BOX.ZPL^FS^FO10,10^A0N,30^FN1^FS^XZ^XA^XFR:BOX.ZPL^FN1^FDa^FS^XZ";
    const d = designFor(stored, options);
    expect(replaceRaw(d, d.labels[0].fields[0].key, "^FO1,1^FDx^FS")).toEqual(
      []
    );
  });
});
