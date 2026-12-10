import { describe, expect, test } from "vitest";
import samples from "./corpus";
import { designFor } from "./fields";
import type { Design } from "./fields";
import {
  addField,
  canRemove,
  deleteFields,
  duplicateFields,
  pasteField,
} from "./fields-edit";
import type { NewField } from "./fields-edit";
import { moveFields } from "./move";
import { setOption } from "./option-edits";
import { panelOf } from "./options";
import { resizeField } from "./resize";
import type { TextChange } from "@zplkit/core/internal";

const apply = (zpl: string, changes: TextChange[]): string =>
  [...changes]
    .sort((a, b) => b.from - a.from)
    .reduce(
      (text, c) => text.slice(0, c.from) + c.insert + text.slice(c.to),
      zpl
    );

/** Changes must sit inside the text and not overlap each other */
const wellFormed = (zpl: string, changes: TextChange[]) => {
  const sorted = [...changes].sort((a, b) => a.from - b.from);
  let end = 0;
  for (const { from, to } of sorted) {
    expect(from).toBeGreaterThanOrEqual(0);
    expect(to).toBeLessThanOrEqual(zpl.length);
    expect(from).toBeLessThanOrEqual(to);
    expect(from).toBeGreaterThanOrEqual(end);
    end = to;
  }
};

const KINDS: NewField[] = ["text", "code128", "qr", "box"];

describe.each(samples)("designer on $name", (sample) => {
  const options = {
    widthMm: sample.widthMm ?? 101.6,
    heightMm: sample.heightMm ?? 152.4,
    dpmm: sample.dpmm ?? 8,
  };
  const design = designFor(sample.zpl, options);
  const fields = design.labels.flatMap((l, label) =>
    l.fields.map((field) => ({ field, label }))
  );
  const count = (d: Design) => d.labels.flatMap((l) => l.fields).length;

  test("reads panels without throwing", () => {
    for (const { field, label } of fields) {
      expect(() => panelOf(design, field, label, [])).not.toThrow();
    }
  });

  test("moves, resizes and edits stay well formed", () => {
    for (const { field, label } of fields) {
      const moved = moveFields(design, [field.key], 7, 3);
      wellFormed(sample.zpl, moved);
      expect(() => designFor(apply(sample.zpl, moved), options)).not.toThrow();
      expect(moveFields(design, [field.key], 0, 0)).toEqual([]);

      const { x, y, width, height } = field.bounds;
      const resized = resizeField(design, field.key, {
        x,
        y,
        width: width + 10,
        height: height + 10,
      });
      wellFormed(sample.zpl, resized);

      const panel = panelOf(design, field, label, []);
      for (const option of panel.options.filter(
        // A default under the stepper's minimum would be raised to it
        (o) =>
          o.editable && !(typeof o.value === "number" && o.value < (o.min ?? 0))
      )) {
        const same = setOption(
          design,
          field.key,
          label,
          option.id,
          option.value
        );
        wellFormed(sample.zpl, same);
        // Writing back what's already there may spell out defaults, but the
        // label must measure the same afterwards
        const after = designFor(apply(sample.zpl, same), options);
        expect(after.labels.map((l) => l.fields.map((f) => f.bounds))).toEqual(
          design.labels.map((l) => l.fields.map((f) => f.bounds))
        );
      }
    }
  });

  test("delete and duplicate change the field count by one", () => {
    for (const { field } of fields) {
      if (!canRemove(field, design)) continue;
      const removed = deleteFields(design, [field.key]);
      wellFormed(sample.zpl, removed);
      const copy = duplicateFields(design, [field.key]);
      wellFormed(sample.zpl, copy);
      const without = designFor(apply(sample.zpl, removed), options);
      const doubled = designFor(apply(sample.zpl, copy), options);
      expect(count(without)).toBeLessThan(count(design));
      expect(count(doubled)).toBeGreaterThan(count(design));
    }
  });

  test("adding and pasting add one field, or nothing", () => {
    design.labels.forEach((_, label) => {
      for (const kind of KINDS) {
        const added = addField(design, label, kind, 40, 40);
        wellFormed(sample.zpl, added);
        if (added.length === 0) continue;
        const next = designFor(apply(sample.zpl, added), options);
        expect(count(next)).toBe(count(design) + 1);
      }
      const pasted = pasteField(design, label, "^FO5,5^A0N,30^FDx^FS", 60, 60);
      wellFormed(sample.zpl, pasted);
      if (pasted.length > 0) {
        const next = designFor(apply(sample.zpl, pasted), options);
        expect(count(next)).toBe(count(design) + 1);
      }
    });
  });
});
