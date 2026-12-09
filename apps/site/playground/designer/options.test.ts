import { describe, expect, test } from "vitest";
import { designFor } from "./fields";
import { focusOption, panelOf } from "./options";
import type { Problem } from "../analyze";

const options = { widthMm: 50, heightMm: 25, dpmm: 8 };

/** The panel of the field on a label, by its position in the label */
const panel = (zpl: string, label = 0, index = 0, problems: Problem[] = []) => {
  const design = designFor(zpl, options);
  return panelOf(design, design.labels[label].fields[index], label, problems);
};
const ids = (zpl: string, label = 0, index = 0) =>
  panel(zpl, label, index).options.map((o) => o.id);
const option = (zpl: string, id: string, label = 0, index = 0) =>
  panel(zpl, label, index).options.find((o) => o.id === id);

describe("panelOf text", () => {
  const zpl = "^XA^FO10,20^A0N,30,25^FDHello^FS^XZ";

  test("lists the options in order with the field's own values", () => {
    expect(ids(zpl)).toEqual([
      "contents",
      "font",
      "height",
      "width",
      "rotation",
      "x",
      "y",
      "block",
    ]);
    const values = Object.fromEntries(
      panel(zpl).options.map((o) => [o.id, o.value])
    );
    expect(values).toEqual({
      contents: "Hello",
      font: "0",
      height: 30,
      width: 25,
      rotation: "N",
      x: 10,
      y: 20,
      block: false,
    });
  });

  test("names the kind, command and line", () => {
    expect(panel(zpl)).toMatchObject({
      kind: "Text",
      command: "^A0",
      line: 1,
      understood: "full",
      canRemove: true,
    });
  });

  test("rotation offers the four orientations", () => {
    expect(option(zpl, "rotation")?.choices?.map((c) => c.value)).toEqual([
      "N",
      "R",
      "I",
      "B",
    ]);
  });

  test("a field block turns block on", () => {
    expect(
      option("^XA^FO10,20^A0N,30,25^FB300,2^FDHi^FS^XZ", "block")?.value
    ).toBe(true);
  });

  test("reads size and font from ^CF when the field has no ^A", () => {
    const cf = "^XA^CF0,40,35^FO10,10^FDHi^FS^XZ";
    expect(option(cf, "height")).toMatchObject({ value: 40, editable: true });
    expect(option(cf, "width")?.value).toBe(35);
    expect(option(cf, "font")?.value).toBe("0");
  });

  test("a field with no ^A or ^CF uses the printer's font A, 9 by 5", () => {
    const bare = "^XA^FO10,10^FDHi^FS^XZ";
    expect(option(bare, "font")?.value).toBe("A");
    expect(option(bare, "height")?.value).toBe(9);
    expect(option(bare, "width")?.value).toBe(5);
  });

  test("a size with only a height has the same width, as the printer draws it", () => {
    const zpl = "^XA^FO10,10^A0N,30^FDHi^FS^XZ";
    expect(option(zpl, "height")?.value).toBe(30);
    expect(option(zpl, "width")?.value).toBe(30);
  });

  test("a bitmap font with only a height is as wide as the printer draws it", () => {
    // Font A is 9 by 5 dots a cell: 30 high is 3 times, so 15 wide
    const zpl = "^XA^FO10,10^AAN,30^FDHi^FS^XZ";
    expect(option(zpl, "width")?.value).toBe(15);
    const cf = "^XA^CFA,30^FO10,10^FDHi^FS^XZ";
    expect(option(cf, "width")?.value).toBe(15);
    // Only a width: the height follows the same magnification
    expect(
      option("^XA^AAN,,10^FDHi^FS^XZ".replace("^AAN", "^FO10,10^AAN"), "height")
        ?.value
    ).toBe(18);
  });

  test("^CF from an earlier label doesn't carry over", () => {
    const zpl = "^XA^CF0,40^FO1,1^FDa^FS^XZ^XA^FO1,1^FDb^FS^XZ";
    expect(option(zpl, "height", 1)?.value).toBe(9);
  });

  test("^FH contents with other escapes are kept as written, with a link to their line", () => {
    const fh = "^XA\n^FO10,20^A0N,30,25\n^FH^FDcaf_C3_A9^FS\n^XZ";
    const p = panel(fh);
    const contents = p.options.find((o) => o.id === "contents");
    expect(contents).toMatchObject({ editable: false, line: 3 });
    expect(contents?.note).toMatch(/Kept as written: .*\^FH.*line 3/);
    expect(p.understood).toBe("partial");
  });

  test("escapes for ^, ~ and _ are shown as the characters, and can be edited", () => {
    const fh = "^XA^FO10,20^A0N,30,25^FH^FDA_5EB_7E_5F^FS^XZ";
    expect(option(fh, "contents")).toMatchObject({
      value: "A^B~_",
      editable: true,
    });
    expect(panel(fh).understood).toBe("full");
  });
});

describe("panelOf Code 128", () => {
  test("reads height, the ^BY bar width and the text line", () => {
    const zpl = "^XA^BY3^FO10,20^BCN,80,N,N^FD123^FS^XZ";
    const p = panel(zpl);
    expect(p).toMatchObject({ kind: "Code 128", command: "^BC" });
    expect(p.options.map((o) => o.id)).toEqual([
      "data",
      "barHeight",
      "barWidth",
      "textLine",
      "rotation",
      "x",
      "y",
      "checkDigit",
    ]);
    expect(option(zpl, "barHeight")?.value).toBe(80);
    expect(option(zpl, "barWidth")?.value).toBe(3);
    expect(option(zpl, "textLine")?.value).toBe("none");
    expect(option(zpl, "checkDigit")?.value).toBe(false);
    expect(option(zpl, "data")?.value).toBe("123");
  });

  test("text line is below by default and above when asked", () => {
    expect(option("^XA^FO1,1^BCN,60^FD1^FS^XZ", "textLine")?.value).toBe(
      "below"
    );
    expect(option("^XA^FO1,1^BCN,60,Y,Y^FD1^FS^XZ", "textLine")?.value).toBe(
      "above"
    );
  });

  test("a field's own ^BY wins over an earlier one", () => {
    const zpl = "^XA^BY2^FO1,1^BY4^BCN,60^FD1^FS^XZ";
    expect(option(zpl, "barWidth")?.value).toBe(4);
  });
});

describe("panelOf QR", () => {
  const zpl = "^XA^FO10,20^BQN,2,4^FDQA,hello^FS^XZ";

  test("splits QA,data into recovery and data", () => {
    const p = panel(zpl);
    expect(p).toMatchObject({ kind: "QR code", command: "^BQ" });
    expect(p.options.map((o) => o.id)).toEqual([
      "data",
      "magnification",
      "recovery",
      "x",
      "y",
    ]);
    expect(option(zpl, "data")?.value).toBe("hello");
    expect(option(zpl, "recovery")?.value).toBe("Q");
    expect(option(zpl, "magnification")?.value).toBe(4);
  });

  test("says how big the code is and where recovery is written", () => {
    const note = option(zpl, "recovery")?.note;
    expect(note).toMatch(/^Model 2, \d+ × \d+ modules\./);
    expect(note).toContain("as QA,");
  });
});

describe("panelOf box", () => {
  test("reads size, thickness, color and rounding", () => {
    const zpl = "^XA^FO10,20^GB200,100,3,W,2^FS^XZ";
    expect(ids(zpl)).toEqual([
      "boxWidth",
      "boxHeight",
      "thickness",
      "color",
      "rounding",
      "x",
      "y",
    ]);
    expect(option(zpl, "boxWidth")?.value).toBe(200);
    expect(option(zpl, "color")?.value).toBe("W");
    expect(option(zpl, "rounding")?.value).toBe(2);
    expect(option(zpl, "thickness")?.note).toBeUndefined();
  });

  test("a thickness of at least the shorter side is filled", () => {
    expect(
      option("^XA^FO10,20^GB200,100,100^FS^XZ", "thickness")?.note
    ).toMatch(/filled/);
  });
});

describe("panelOf fields that aren't understood", () => {
  test("a ^B4 field has position and its raw ZPL", () => {
    const zpl = "^XA^FO10,10^B4N,10^FDx^FS^XZ";
    const p = panel(zpl);
    expect(p).toMatchObject({
      understood: "none",
      command: "^B4",
      raw: "^FO10,10^B4N,10^FDx^FS",
    });
    expect(p.options.map((o) => o.id)).toEqual(["x", "y"]);
    expect(p.note).toBe(
      "zplkit can't draw or edit ^B4 fields yet. You can still move it; the rest is kept exactly as written. The outline on the label is an estimate."
    );
  });
});

describe("panelOf notices", () => {
  test("a lint problem on the field comes first", () => {
    const zpl = "^XA^FO10,20^A0N,30,25^FDHello^FS^XZ";
    const problem: Problem = {
      from: zpl.indexOf("^FD"),
      to: zpl.indexOf("^FS"),
      line: 1,
      severity: "warning",
      rule: "font-too-small",
      message: "Too small to read",
    };
    expect(panel(zpl, 0, 0, [problem]).notices[0]).toEqual({
      kind: "problem",
      title: "font-too-small",
      text: "Too small to read",
    });
  });

  test("a stored format's field is shared, with contents for its own label", () => {
    const zpl =
      "^XA^DFR:BOX.ZPL^FS^FO10,10^A0N,30^FN1^FS^XZ" +
      "^XA^XFR:BOX.ZPL^FN1^FDa^FS^XZ^XA^XFR:BOX.ZPL^FN1^FDb^FS^XZ";
    const p = panel(zpl, 1);
    expect(p.notices).toEqual([
      {
        kind: "shared",
        title: "Shared by 2 labels",
        text: "Written once in the stored format R:BOX.ZPL. Position, font and size change on all 2.",
      },
    ]);
    const contents = p.options.find((o) => o.id === "contents");
    expect(contents).toMatchObject({
      value: "b",
      scope: "Label 2 only · ^FN1",
    });
  });
});

describe("focusOption", () => {
  /** The option the cursor at `marker`'s position in `zpl` opens on */
  const focusAt = (zpl: string, marker: string, after = false) => {
    const design = designFor(zpl, options);
    const field = design.labels[0].fields[0];
    const offset = zpl.indexOf(marker) + (after ? marker.length : 0);
    return focusOption(panelOf(design, field, 0, []), design, field, offset);
  };

  test("the cursor in the data opens contents", () => {
    const zpl = "^XA^FO10,10^A0N,30,30^FDHello^FS^XZ";
    expect(focusAt(zpl, "Hello")).toBe("contents");
    expect(focusAt(zpl, "^FD")).toBe("contents");
    // At the end of the data, still in it
    expect(focusAt(zpl, "Hello", true)).toBe("contents");
  });

  test("the cursor in the data of a barcode opens data", () => {
    expect(focusAt("^XA^FO10,10^BCN,60^FD123^FS^XZ", "123")).toBe("data");
  });

  test("the cursor in ^A opens height, in ^BY bar width, in ^FO x", () => {
    const text = "^XA^FO10,10^A0N,30,30^FDHi^FS^XZ";
    expect(focusAt(text, "^A0N")).toBe("height");
    expect(focusAt(text, "10,10")).toBe("x");
    const bars = "^XA^FO10,10^BY3^BCN,60^FD1^FS^XZ";
    expect(focusAt(bars, "^BY3")).toBe("barWidth");
    expect(focusAt(bars, "^BCN")).toBe("barHeight");
  });

  test("a cursor on no command of the field opens nothing", () => {
    const zpl = "^XA^FO10,10^A0N,30,30^FDHi^FS^XZ";
    const inside = zpl.indexOf("^FS") + 1;
    const design = designFor(zpl, options);
    const field = design.labels[0].fields[0];
    expect(
      focusOption(panelOf(design, field, 0, []), design, field, inside)
    ).toBeUndefined();
  });

  test("an option the panel doesn't have is not focused", () => {
    // ^B4 fields only have a position
    expect(focusAt("^XA^FO10,10^B4N,10^FDx^FS^XZ", "^FDx")).toBeUndefined();
  });
});
