import { parse } from "@zplkit/core";
import { changesDelimiter, editParameters } from "@zplkit/core/internal";
import type { Command } from "@zplkit/core";
import type { TextChange } from "@zplkit/core/internal";
import type { DesignField } from "@zplkit/render/internal";
import type { Design } from "./fields";
import { dotsPerUnit, inUnits, moveFields } from "./move";

type NewField = "text" | "code128" | "qr" | "box";

/** How far a duplicate sits from its original, in dots */
const DUPLICATE_OFFSET = 10;

/**
 * The ZPL of each new field, with `^` for the command prefix. `size` writes
 * a size in dots in the label's ^MU units; ^BQ's magnification isn't one.
 */
const templates: Record<
  NewField,
  (x: number, y: number, size: (dots: number) => number) => string
> = {
  text: (x, y, size) => `^FO${x},${y}^A0N,${size(30)}^FDText^FS`,
  code128: (x, y, size) => `^FO${x},${y}^BCN,${size(60)}^FD12345678^FS`,
  qr: (x, y) => `^FO${x},${y}^BQN,2,4^FDQA,https://zplkit.fingal.dev^FS`,
  box: (x, y, size) => `^FO${x},${y}^GB${size(120)},${size(60)},${size(3)}^FS`,
};

/**
 * The commands whose effect ends with their field, which deleting it
 * removes. Others, like ^BY and ^CF, set what later fields use, and
 * commands zplkit doesn't model may too, so they stay.
 */
const FIELD_SCOPED = new Set<Command["type"]>([
  "FieldOrigin",
  "FieldTypeset",
  "Font",
  "FontByName",
  "FieldData",
  "FieldSeparator",
  // Drawing
  "GraphicBox",
  "GraphicCircle",
  "GraphicEllipse",
  "GraphicDiagonal",
  "GraphicField",
  "GraphicSymbol",
  "RecallGraphic",
  "ImageMove",
  "Code11",
  "Code128",
  "Code39",
  "Code93",
  "Codabar",
  "Interleaved2of5",
  "Industrial2of5",
  "Standard2of5",
  "Logmars",
  "Msi",
  "Plessey",
  "Ean13",
  "Ean8",
  "UpcA",
  "UpcE",
  "UpcEanExtension",
  "PostalCode",
  "Planet",
  "Gs1DataBar",
  "Pdf417",
  "MicroPdf417",
  "DataMatrix",
  "QrCode",
  "Aztec",
  "MaxiCode",
  // Field modifiers, and ^FX comments inside the field
  "FieldReverse",
  "FieldHexIndicator",
  "FieldBlock",
  "TextBlock",
  "FieldParameter",
  "SerialNumber",
  "SerializationField",
  "FieldNumber",
  "FieldClock",
  "Comment",
]);

/**
 * Whether a command is a barcode zplkit doesn't model: raw ^B and a letter or
 * digit, except ^BY, which sets what later barcodes use
 */
const isRawBarcode = ({ type, zpl }: Command & { zpl?: string }): boolean =>
  type === "Raw" &&
  /^.B[A-Za-z0-9]/.test(zpl ?? "") &&
  !/^.BY/i.test(zpl ?? "");

/** The first and last character a field's commands take, if it has any */
const rangeOf = (
  design: Design,
  field: DesignField
): { from: number; to: number } | undefined => {
  const spans = field.commands.flatMap((index) => {
    const span = design.commands[index]?.span;
    return span ? [span] : [];
  });
  if (spans.length === 0) return undefined;
  return {
    from: Math.min(...spans.map((s) => s.start)),
    to: Math.max(...spans.map((s) => s.end)),
  };
};

/**
 * Where a label's ^XZ is, how many dots one of its ^MU units is there, and
 * the label home (^LH) in dots, which positions are written from. Labels
 * where a position on the picture isn't the one to print (shifted by ^LS or
 * ^LT, mirrored, inverted) are `unplaceable`: a field would print elsewhere.
 */
const endOf = (design: Design, label: number) => {
  const first = design.labels[label];
  const start = first?.start;
  if (start === undefined) return undefined;
  const index = design.commands.findIndex(
    (command, i) => i > start && command.type === "EndFormat"
  );
  const at = design.commands[index]?.span?.start;
  if (at === undefined) return undefined;
  const perUnit = dotsPerUnit(design);
  const home = { x: 0, y: 0 };
  let unplaceable = Boolean(first.mirrored || first.inverted);
  for (let i = start + 1; i < index; i++) {
    const command = design.commands[i];
    if (command.type === "LabelHome") {
      home.x = command.x * perUnit[i];
      home.y = command.y * perUnit[i];
    } else if (command.type === "LabelShift" || command.type === "LabelTop") {
      const amount =
        command.type === "LabelShift" ? command.shift : command.offset;
      if (amount) unplaceable = true;
    }
  }
  return { start: at, perUnit: perUnit[index], home, unplaceable };
};

/** Put ZPL on its own line before a label's ^XZ, or right before it */
const insertBeforeEnd = (design: Design, start: number, zpl: string) => {
  const ownLine = design.zpl.charAt(start - 1) === "\n";
  return { from: start, to: start, insert: ownLine ? `${zpl}\n` : zpl };
};

/** Add a field at a point on a label, before the label's ^XZ */
const addField = (
  design: Design,
  label: number,
  kind: NewField,
  x: number,
  y: number
): TextChange[] => {
  const end = endOf(design, label);
  if (!end || end.unplaceable || changesDelimiter(design.zpl)) return [];
  const { perUnit, home } = end;
  const prefix = design.zpl.charAt(end.start);
  const zpl = templates[kind](
    Math.max(0, inUnits(x - home.x, perUnit)),
    Math.max(0, inUnits(y - home.y, perUnit)),
    (dots) => inUnits(dots, perUnit)
  ).replaceAll("^", prefix);
  return [insertBeforeEnd(design, end.start, zpl)];
};

/**
 * Add pasted field ZPL at a point, moving its ^FO or ^FT there if it has
 * one. Only the position is converted to the label's ^MU units: the pasted
 * field's sizes stay as the person wrote them. Pastes that would change what
 * follows them, like whole labels or a ^CD, are left out.
 */
const pasteField = (
  design: Design,
  label: number,
  zpl: string,
  x: number,
  y: number
): TextChange[] => {
  const end = endOf(design, label);
  if (!end || end.unplaceable || changesDelimiter(design.zpl)) return [];
  if (design.zpl.charAt(end.start) !== "^") return [];
  let pasted = zpl.trim();
  // Whole labels, and changed prefixes or delimiters, reach past the field
  if (/[\^~]\s*(X[AZ]|C[CDT])/i.test(pasted)) return [];
  try {
    const { commands } = parse(pasted);
    const origin = commands.find(
      (c) => c.type === "FieldOrigin" || c.type === "FieldTypeset"
    );
    // Only a whole field: text, URLs and half fields are not for the label
    if (!origin || !commands.some((c) => c.type === "FieldSeparator")) {
      return [];
    }
    const { from, to, insert } = editParameters(pasted, origin, {
      0: Math.max(0, inUnits(x - end.home.x, end.perUnit)),
      1: Math.max(0, inUnits(y - end.home.y, end.perUnit)),
    });
    pasted = pasted.slice(0, from) + insert + pasted.slice(to);
  } catch {
    return [];
  }
  return [insertBeforeEnd(design, end.start, pasted)];
};

/** New field ZPL on a label, and the offset in the new text where it starts */
type Placed = { changes: TextChange[]; selectAt: number };

/** The insert as a placement, or undefined when it was refused */
const placed = (changes: TextChange[]): Placed | undefined =>
  changes.length > 0 ? { changes, selectAt: changes[0].from } : undefined;

/** addField, saying where the new field starts so it can be selected */
const addFieldAt = (
  design: Design,
  label: number,
  kind: NewField,
  x: number,
  y: number
): Placed | undefined => placed(addField(design, label, kind, x, y));

/** pasteField, saying where the pasted field starts so it can be selected */
const pasteFieldAt = (
  design: Design,
  label: number,
  zpl: string,
  x: number,
  y: number
): Placed | undefined => placed(pasteField(design, label, zpl, x, y));

/**
 * Whether deleteFields and duplicateFields can take a field: it starts with
 * ^FO or ^FT, ends with ^FS, and its commands are next to each other
 */
const canRemove = (field: DesignField, design: Design): boolean => {
  const { commands } = field;
  const first = design.commands[commands[0]];
  const last = design.commands[commands[commands.length - 1]];
  return (
    (first?.type === "FieldOrigin" || first?.type === "FieldTypeset") &&
    last?.type === "FieldSeparator" &&
    commands.every((index, i) => index === commands[0] + i) &&
    rangeOf(design, field) !== undefined
  );
};

/** The fields for keys that can be removed, in the order of the ZPL */
const removable = (design: Design, keys: number[]) => {
  const fields = design.labels.flatMap((label) => label.fields);
  return [...new Set(keys)]
    .flatMap((key) => {
      const field = fields.find((f) => f.key === key);
      const range = field && rangeOf(design, field);
      return field && range && canRemove(field, design) ? [range] : [];
    })
    .sort((a, b) => a.from - b.from);
};

/** Copy fields after themselves, 10 dots right and down */
const duplicateFields = (design: Design, keys: number[]): TextChange[] =>
  [...new Set(keys)]
    .flatMap((key) => {
      const [range] = removable(design, [key]);
      if (!range) return [];
      // Move the original's ^FO or ^FT, then take the moved text as the copy
      let copy = design.zpl.slice(range.from, range.to);
      for (const { from, to, insert } of moveFields(
        design,
        [key],
        DUPLICATE_OFFSET,
        DUPLICATE_OFFSET
      )) {
        copy =
          copy.slice(0, from - range.from) +
          insert +
          copy.slice(to - range.from);
      }
      return [{ from: range.to, to: range.to, insert: copy }];
    })
    .sort((a, b) => a.from - b.from);

/**
 * Remove fields: the commands that only make the field, from its ^FO or ^FT
 * to its ^FS. Settings among them that later fields use keep their text.
 */
const deleteFields = (design: Design, keys: number[]): TextChange[] =>
  removable(design, keys).flatMap((range) => {
    const changes: TextChange[] = [];
    // Whether the last command was removed, so this one joins its change
    let joined = false;
    for (const command of design.commands) {
      const { type, span } = command;
      if (!span || span.start < range.from || span.end > range.to) continue;
      if (!FIELD_SCOPED.has(type) && !isRawBarcode(command)) {
        joined = false;
      } else if (joined) {
        changes[changes.length - 1].to = span.end;
      } else {
        changes.push({ from: span.start, to: span.end, insert: "" });
        joined = true;
      }
    }
    return changes;
  });

export type { NewField, Placed };
/**
 * Where a new field goes when its first choice is taken: a field's top left
 * already there steps it down and right, so adding twice doesn't stack them.
 * Stays inside the label when its size is given.
 */
const freeSpot = (
  fields: { bounds: { x: number; y: number } }[],
  x: number,
  y: number,
  step: number,
  label?: { width: number; height: number }
): { x: number; y: number } => {
  const taken = (px: number, py: number) =>
    fields.some(
      ({ bounds }) =>
        Math.abs(bounds.x - px) < step / 2 && Math.abs(bounds.y - py) < step / 2
    );
  let spot = { x, y };
  while (taken(spot.x, spot.y)) {
    const next = { x: spot.x + step, y: spot.y + step };
    if (label && (next.x >= label.width || next.y >= label.height)) break;
    spot = next;
  }
  return spot;
};

export {
  freeSpot,
  addField,
  addFieldAt,
  canRemove,
  deleteFields,
  duplicateFields,
  pasteField,
  pasteFieldAt,
  rangeOf,
};
