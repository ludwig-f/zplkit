import { describe, expect, test } from "vitest";
import { designFor } from "./fields";
import {
  freeSpot,
  addField,
  addFieldAt,
  canRemove,
  deleteFields,
  duplicateFields,
  pasteField,
  pasteFieldAt,
} from "./fields-edit";
import type { TextChange } from "@zplkit/core/internal";

const options = { widthMm: 50, heightMm: 25, dpmm: 8 };

/** Apply changes from the end, so earlier offsets stay valid */
const apply = (zpl: string, changes: TextChange[]): string =>
  [...changes]
    .sort((a, b) => b.from - a.from)
    .reduce(
      (text, c) => text.slice(0, c.from) + c.insert + text.slice(c.to),
      zpl
    );

describe("addField", () => {
  test("adds text before ^XZ", () => {
    const zpl = "^XA\n^FO10,10^GB10,10,10^FS\n^XZ";
    const design = designFor(zpl, options);
    expect(apply(zpl, addField(design, 0, "text", 40, 50))).toBe(
      "^XA\n^FO10,10^GB10,10,10^FS\n^FO40,50^A0N,30^FDText^FS\n^XZ"
    );
  });

  test("adds to the recalling label, not the stored format", () => {
    const zpl =
      "^XA^DFR:BOX.ZPL^FS^FO10,10^A0N,30^FN1^FS^XZ^XA^XFR:BOX.ZPL^FN1^FDa^FS^XZ";
    const design = designFor(zpl, options);
    const [change] = addField(design, 0, "box", 5, 6);
    expect(change.from).toBe(zpl.lastIndexOf("^XZ"));
  });

  test("adds to the right label", () => {
    const zpl = "^XA^FO1,1^GB10,10,10^FS^XZ^XA^FO2,2^GB10,10,10^FS^XZ";
    const design = designFor(zpl, options);
    expect(apply(zpl, addField(design, 1, "box", 5, 6))).toBe(
      "^XA^FO1,1^GB10,10,10^FS^XZ^XA^FO2,2^GB10,10,10^FS^FO5,6^GB120,60,3^FS^XZ"
    );
  });

  test("sizes new fields in dots, written in the label's ^MU units", () => {
    const zpl = "^XA^MUM^XZ";
    const design = designFor(zpl, options);
    const box = apply(zpl, addField(design, 0, "box", 80, 80));
    expect(box).toBe("^XA^MUM^FO10,10^GB15,7.5,0.38^FS^XZ");
    expect(designFor(box, options).labels[0].fields[0].bounds).toEqual({
      x: 80,
      y: 80,
      width: 120,
      height: 60,
    });
    expect(apply(zpl, addField(design, 0, "text", 80, 80))).toBe(
      "^XA^MUM^FO10,10^A0N,3.75^FDText^FS^XZ"
    );
    expect(apply(zpl, addField(design, 0, "code128", 80, 80))).toBe(
      "^XA^MUM^FO10,10^BCN,7.5^FD12345678^FS^XZ"
    );
    expect(apply(zpl, addField(design, 0, "qr", 80, 80))).toBe(
      "^XA^MUM^FO10,10^BQN,2,4^FDQA,https://zplkit.fingal.dev^FS^XZ"
    );
  });

  test("writes whole dots", () => {
    const zpl = "^XA^XZ";
    const design = designFor(zpl, options);
    expect(apply(zpl, addField(design, 0, "box", 40.6, 50.2))).toBe(
      "^XA^FO41,50^GB120,60,3^FS^XZ"
    );
  });

  test("won't add after a ^CD changed the delimiter", () => {
    const design = designFor("^XA^CD|^XZ", options);
    expect(addField(design, 0, "text", 10, 10)).toEqual([]);
  });
});

describe("pasteField", () => {
  test("pastes a field where it's dropped", () => {
    const zpl = "^XA^XZ";
    const design = designFor(zpl, options);
    expect(
      apply(zpl, pasteField(design, 0, "^FO0,0^A0N,30^FDHi^FS", 40, 50))
    ).toBe("^XA^FO40,50^A0N,30^FDHi^FS^XZ");
  });

  test("moves only the position on labels in other units", () => {
    const zpl = "^XA^MUM^XZ";
    const design = designFor(zpl, options);
    expect(
      apply(zpl, pasteField(design, 0, "^FO0,0^GB80,40,3^FS", 80, 80))
    ).toBe("^XA^MUM^FO10,10^GB80,40,3^FS^XZ");
  });

  test("won't paste whole labels", () => {
    const design = designFor("^XA^XZ", options);
    expect(pasteField(design, 0, "^XA^FO0,0^GB10,10,10^FS^XZ", 10, 10)).toEqual(
      []
    );
    expect(pasteField(design, 0, "^FO0,0^GB10,10,10^FS^XZ", 10, 10)).toEqual(
      []
    );
  });

  test("won't paste after a ^CD changed the delimiter", () => {
    const design = designFor("^XA^CD|^XZ", options);
    expect(pasteField(design, 0, "^FO0,0^FDHi^FS", 10, 10)).toEqual([]);
  });

  test("won't paste where the prefix isn't ^", () => {
    const design = designFor("^XA^CC#\n#XZ", options);
    expect(pasteField(design, 0, "^FO0,0^FDHi^FS", 10, 10)).toEqual([]);
  });

  test("won't paste a changed prefix or delimiter", () => {
    const design = designFor("^XA^XZ", options);
    for (const pasted of ["^CD|^FO0,0^FDHi^FS", "^CC#\n#FO0,0#FS"]) {
      expect(pasteField(design, 0, pasted, 10, 10)).toEqual([]);
    }
  });

  test("never throws", () => {
    const design = designFor("^XA^XZ", options);
    for (const pasted of ["", "^", "^FT", "^FO,", "^FO0,0^FS^FS"]) {
      expect(() => pasteField(design, 0, pasted, 10, 10)).not.toThrow();
    }
  });
});

describe("duplicateFields", () => {
  test("duplicates a field next to itself", () => {
    const zpl = "^XA^FO10,10^GB10,10,10^FS^XZ";
    const design = designFor(zpl, options);
    const key = design.labels[0].fields[0].key;
    expect(apply(zpl, duplicateFields(design, [key]))).toBe(
      "^XA^FO10,10^GB10,10,10^FS^FO20,20^GB10,10,10^FS^XZ"
    );
  });

  test("fills in a ^FT's missing values", () => {
    const zpl = "^XA^FT,60^A0N,30^FDb^FS^XZ";
    const design = designFor(zpl, options);
    const key = design.labels[0].fields[0].key;
    expect(apply(zpl, duplicateFields(design, [key]))).toBe(
      "^XA^FT,60^A0N,30^FDb^FS^FT10,70^A0N,30^FDb^FS^XZ"
    );
  });
});

describe("deleteFields", () => {
  test("deletes a barcode command zplkit doesn't model with its field", () => {
    const zpl = "^XA^FO10,10^B4N,20^FDAB^FS^FO10,60^A0N,30^FDx^FS^XZ";
    const design = designFor(zpl, options);
    const key = design.labels[0].fields[0].key;
    expect(apply(zpl, deleteFields(design, [key]))).toBe(
      "^XA^FO10,60^A0N,30^FDx^FS^XZ"
    );
  });

  test("deletes a field and nothing else", () => {
    const zpl = "^XA^BY3^FO10,10^BCN,60^FD1^FS^FO10,90^BCN,60^FD2^FS^XZ";
    const design = designFor(zpl, options);
    const key = design.labels[0].fields[0].key;
    expect(apply(zpl, deleteFields(design, [key]))).toBe(
      "^XA^BY3^FO10,90^BCN,60^FD2^FS^XZ"
    );
  });

  test("keeps settings later fields use", () => {
    const zpl = "^XA^FO10,10^BY3^BCN,60^FD1^FS^FO10,90^BCN,60^FD2^FS^XZ";
    const design = designFor(zpl, options);
    const key = design.labels[0].fields[0].key;
    expect(apply(zpl, deleteFields(design, [key]))).toBe(
      "^XA^BY3^FO10,90^BCN,60^FD2^FS^XZ"
    );

    const font = "^XA^FO10,10^CF0,40^FDa^FS^FO10,60^FDb^FS^XZ";
    const fontDesign = designFor(font, options);
    const first = fontDesign.labels[0].fields[0].key;
    expect(apply(font, deleteFields(fontDesign, [first]))).toBe(
      "^XA^CF0,40^FO10,60^FDb^FS^XZ"
    );
  });

  test("deletes the field's own modifiers and comments", () => {
    const zpl = "^XA\n^FO10,10^FR^FXnote^GB10,10,10^FS\n^XZ";
    const design = designFor(zpl, options);
    const key = design.labels[0].fields[0].key;
    expect(apply(zpl, deleteFields(design, [key]))).toBe("^XA\n\n^XZ");
  });

  test("won't delete a field without a position", () => {
    const design = designFor("^XA^CF0,30^FDHi^FS^XZ", options);
    expect(canRemove(design.labels[0].fields[0], design)).toBe(false);
  });

  test("won't delete a stored format's field filled by another label", () => {
    const design = designFor(
      "^XA^DFR:BOX.ZPL^FS^FO10,10^A0N,30^FN1^FS^XZ^XA^XFR:BOX.ZPL^FN1^FDa^FS^XZ",
      options
    );
    expect(canRemove(design.labels[0].fields[0], design)).toBe(false);
  });
});

/** The offsets where a label's fields start */
const startsOn = (zpl: string, label: number) => {
  const design = designFor(zpl, options);
  return design.labels[label].fields.map(
    (field) => design.commands[field.commands[0]].span?.start
  );
};

describe("addFieldAt", () => {
  test("says where the new field starts, so it can be selected", () => {
    const zpl = "^XA\n^FO10,10^GB10,10,10^FS\n^XZ";
    const placed = addFieldAt(designFor(zpl, options), 0, "text", 40, 50);
    const next = apply(zpl, placed!.changes);
    expect(next.slice(placed!.selectAt, placed!.selectAt + 12)).toBe(
      "^FO40,50^A0N"
    );
    expect(startsOn(next, 0)).toContain(placed!.selectAt);
  });

  test("converts the point to the label's ^MU units", () => {
    const zpl = "^XA^MUM^FO0,0^GB8,8,1^FS^XZ";
    const placed = addFieldAt(designFor(zpl, options), 0, "text", 80, 40);
    expect(apply(zpl, placed!.changes)).toContain("^FO10,5^A0N");
  });

  test("adds to the second label only", () => {
    const zpl = "^XA^FO1,1^GB10,10,10^FS^XZ^XA^FO2,2^GB10,10,10^FS^XZ";
    const placed = addFieldAt(designFor(zpl, options), 1, "qr", 5, 6);
    const next = apply(zpl, placed!.changes);
    expect(next.startsWith("^XA^FO1,1^GB10,10,10^FS^XZ^XA")).toBe(true);
    expect(startsOn(next, 1)).toContain(placed!.selectAt);
    expect(startsOn(next, 0)).not.toContain(placed!.selectAt);
  });

  test("is undefined after a ^CD changed the delimiter", () => {
    const design = designFor("^XA^CD|^XZ", options);
    expect(addFieldAt(design, 0, "text", 10, 10)).toBeUndefined();
  });

  test("is undefined on a label without ^XZ", () => {
    const design = designFor("^XA^FO1,1^GB10,10,10^FS", options);
    expect(addFieldAt(design, 0, "text", 10, 10)).toBeUndefined();
  });
});

describe("pasteFieldAt", () => {
  test("moves the pasted ^FO to the point and says where it starts", () => {
    const zpl = "^XA^XZ";
    const placed = pasteFieldAt(
      designFor(zpl, options),
      0,
      "^FO0,0^A0N,30^FDHi^FS",
      40,
      50
    );
    const next = apply(zpl, placed!.changes);
    expect(next).toBe("^XA^FO40,50^A0N,30^FDHi^FS^XZ");
    expect(startsOn(next, 0)).toContain(placed!.selectAt);
  });

  test("refuses text that is not a field", () => {
    const design = designFor("^XA^XZ", options);
    for (const text of [
      "hello",
      "https://zplkit.fingal.dev",
      "^XA^FO1,1^FDa^FS^XZ",
      "",
      "   ",
    ]) {
      expect(pasteFieldAt(design, 0, text, 10, 10)).toBeUndefined();
    }
  });

  test("refuses a field without ^FS", () => {
    const design = designFor("^XA^XZ", options);
    expect(pasteFieldAt(design, 0, "^FO10,10^FDhi", 10, 10)).toBeUndefined();
  });

  test("refuses a field without ^FO or ^FT", () => {
    const design = designFor("^XA^XZ", options);
    expect(pasteFieldAt(design, 0, "^FDhi^FS", 10, 10)).toBeUndefined();
  });
});

/** Where the renderer draws the field a placement made, which should be the point asked for */
const drawnAt = (
  zpl: string,
  placed: { changes: TextChange[]; selectAt: number } | undefined
) => {
  const next = apply(zpl, placed!.changes);
  const design = designFor(next, options);
  const fields = design.labels.flatMap((l) => l.fields);
  const field = fields.find(
    (f) => design.commands[f.commands[0]].span?.start === placed!.selectAt
  );
  return field && { x: field.bounds.x, y: field.bounds.y };
};

describe("added and pasted fields land where they were put", () => {
  test("on a label with a ^LH", () => {
    const zpl = "^XA^LH30,20^FO0,0^GB8,8,1^FS^XZ";
    const design = designFor(zpl, options);
    expect(drawnAt(zpl, addFieldAt(design, 0, "box", 80, 80))).toEqual({
      x: 80,
      y: 80,
    });
    expect(
      drawnAt(zpl, pasteFieldAt(design, 0, "^FO0,0^GB8,8,1^FS", 80, 80))
    ).toEqual({ x: 80, y: 80 });
  });

  test("on a label with a ^LH written in millimeters", () => {
    const zpl = "^XA^MUM^LH2,1^FO0,0^GB1,1,1^FS^XZ";
    const design = designFor(zpl, options);
    expect(drawnAt(zpl, addFieldAt(design, 0, "box", 80, 80))).toEqual({
      x: 80,
      y: 80,
    });
  });

  test("a ^LH on the first label doesn't move the second", () => {
    const zpl = "^XA^LH30,20^FO0,0^GB8,8,1^FS^XZ^XA^FO0,0^GB8,8,1^FS^XZ";
    const design = designFor(zpl, options);
    expect(drawnAt(zpl, addFieldAt(design, 1, "box", 80, 80))).toEqual({
      x: 80,
      y: 80,
    });
  });

  test("a field is never placed left of or above ^LH", () => {
    const zpl = "^XA^LH30,20^XZ";
    const design = designFor(zpl, options);
    const placed = addFieldAt(design, 0, "box", 5, 5);
    expect(apply(zpl, placed!.changes)).toContain("^FO0,0^GB");
  });

  test("is refused where the printed position isn't the clicked one", () => {
    for (const zpl of [
      "^XA^LS40^XZ",
      "^XA^LT20^XZ",
      "^XA^PMY^XZ",
      "^XA^POI^XZ",
    ]) {
      const design = designFor(zpl, options);
      expect(addFieldAt(design, 0, "text", 80, 80)).toBeUndefined();
      expect(pasteFieldAt(design, 0, "^FO0,0^FDHi^FS", 80, 80)).toBeUndefined();
    }
  });
});

describe("freeSpot", () => {
  const at = (x: number, y: number) => ({
    bounds: { x, y, width: 50, height: 20 },
  });

  test("keeps a spot nothing is near", () => {
    expect(freeSpot([at(300, 300)], 40, 50, 20)).toEqual({ x: 40, y: 50 });
  });

  test("steps down and right past fields already there", () => {
    expect(freeSpot([at(40, 50)], 40, 50, 20)).toEqual({ x: 60, y: 70 });
    expect(freeSpot([at(40, 50), at(60, 70)], 40, 50, 20)).toEqual({
      x: 80,
      y: 90,
    });
  });

  test("stays on the label", () => {
    const crowded = Array.from({ length: 30 }, (_, i) =>
      at(40 + 20 * i, 50 + 20 * i)
    );
    const { x, y } = freeSpot(crowded, 40, 50, 20, { width: 200, height: 150 });
    expect(x).toBeLessThan(200);
    expect(y).toBeLessThan(150);
  });
});
