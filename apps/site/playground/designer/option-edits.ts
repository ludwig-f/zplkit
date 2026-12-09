import { escapeFieldData } from "@zplkit/core";
import { changesDelimiter, editParameters } from "@zplkit/core/internal";
import type { TextChange } from "@zplkit/core/internal";
import type { DesignField } from "@zplkit/render/internal";
import type { Design } from "./fields";
import { canRemove, rangeOf } from "./fields-edit";
import { dotsPerUnit, inUnits, moveFields } from "./move";
import {
  escape,
  hexOf,
  lookup,
  ORIENTED,
  panelOf,
  QR_PREFIX,
  type OptionId,
} from "./options";

type Value = string | number | boolean;

/** What an edit works on: a field on a label, with its text and units */
type Target = {
  design: Design;
  field: DesignField;
  label: number;
  /** Dots in one ^MU unit at each command */
  dots: number[];
};

/** The index of the field's first command of a type */
const find = ({ design, field }: Target, type: string): number | undefined =>
  field.commands.find((i) => design.commands[i]?.type === type);

/** Where new commands go in a field: before its data, or its field number */
const anchorOf = (target: Target): number | undefined =>
  find(target, "FieldData") ?? find(target, "FieldNumber");

/** The prefix a command was written with, usually ^ */
const prefixAt = ({ design }: Target, index: number): string =>
  design.zpl.charAt(design.commands[index]?.span?.start ?? 0) || "^";

/**
 * Change the data of the field's ^FD, with ^FH and hex escapes if it needs
 * them; `keep` is what stays at the start of the data, like a QR code's "QA,"
 */
const setData = (target: Target, text: string, keep = ""): TextChange[] => {
  const { design } = target;
  const index = find(target, "FieldData");
  const command = index === undefined ? undefined : design.commands[index];
  if (index === undefined || command?.type !== "FieldData" || !command.span) {
    return [];
  }
  const { start, end } = command.span;
  // Under ^FH, only escapes the designer writes are edited, and written back
  // the same way; any others are never rewritten
  const hex = hexOf(design, target.field, command.data);
  if (hex === "kept") return [];
  if (hex === "editable") {
    return [{ from: start + 3, to: end, insert: keep + escape(text) }];
  }
  const escaped = escapeFieldData(text);
  const changes: TextChange[] = [
    { from: start + 3, to: end, insert: keep + escaped.data },
  ];
  if (escaped.needsHexIndicator) {
    const prefix = prefixAt(target, index);
    changes.unshift({ from: start, to: start, insert: `${prefix}FH` });
  }
  return changes;
};

/** Set the field's position, in dots, as the difference from where it is */
const setPosition = (
  target: Target,
  axis: "x" | "y",
  value: number
): TextChange[] => {
  const { design, field, label } = target;
  const current = panelOf(design, field, label, []).options.find(
    (o) => o.id === axis
  );
  const change = value - Number(current?.value ?? 0);
  if (change === 0) return [];
  // moveFields takes a distance on screen, which a turned or mirrored label
  // prints the other way
  const { mirrored, inverted } = design.labels[label];
  const flipX = Boolean(mirrored) !== Boolean(inverted) ? -1 : 1;
  const flipY = inverted ? -1 : 1;
  return axis === "x"
    ? moveFields(design, [field.key], change * flipX, 0)
    : moveFields(design, [field.key], 0, change * flipY);
};

const TEXT_STYLE = new Set<OptionId>(["font", "height", "width", "rotation"]);

/** Change a text field's font, size or rotation, on its own ^A (made if it has none) */
const setStyle = (target: Target, id: OptionId, value: Value): TextChange[] => {
  const { design, field, label, dots } = target;
  if (find(target, "FontByName") !== undefined) return [];
  const own = find(target, "Font");
  const command = own === undefined ? undefined : design.commands[own];
  if (own !== undefined && command?.type === "Font") {
    const perUnit = dots[own];
    const size = (n: number) => inUnits(Math.max(10, n), perUnit);
    if (id === "height") {
      return [editParameters(design.zpl, command, { 1: size(Number(value)) })];
    }
    if (id === "width") {
      return [editParameters(design.zpl, command, { 2: size(Number(value)) })];
    }
    const text = design.zpl.slice(command.span?.start, command.span?.end);
    const written = text.slice(2).split(",")[0];
    const font = id === "font" ? String(value) : command.font;
    const rest = id === "font" ? written.slice(1) : String(value);
    return [editParameters(design.zpl, command, { 0: `${font}${rest}` })];
  }

  // No ^A of its own: make one from what the field uses now, so ^CF stays
  // as it is for the fields after it
  const anchor = anchorOf(target);
  const at = anchor === undefined ? undefined : design.commands[anchor]?.span;
  if (anchor === undefined || !at) return [];
  const now = Object.fromEntries(
    panelOf(design, field, label, []).options.map((o) => [o.id, o.value])
  );
  const next = { ...now, [id]: value };
  const perUnit = dots[anchor];
  const size = (n: unknown, changed: boolean) =>
    inUnits(changed ? Math.max(10, Number(n)) : Number(n), perUnit);
  const prefix = prefixAt(target, anchor);
  return [
    {
      from: at.start,
      to: at.start,
      insert: `${prefix}A${next.font}${next.rotation},${size(
        next.height,
        id === "height"
      )},${size(next.width, id === "width")}`,
    },
  ];
};

/** Turn a text block on, across to the label's right edge, or off */
const setBlock = (target: Target, on: boolean): TextChange[] => {
  const { design, field, label, dots } = target;
  const existing = find(target, "FieldBlock");
  if (existing !== undefined) {
    const span = design.commands[existing]?.span;
    return !on && span ? [{ from: span.start, to: span.end, insert: "" }] : [];
  }
  const anchor = anchorOf(target);
  const at = anchor === undefined ? undefined : design.commands[anchor]?.span;
  if (!on || anchor === undefined || !at) return [];
  const x = Number(
    panelOf(design, field, label, []).options.find((o) => o.id === "x")?.value
  );
  const width = Math.max(1, design.labels[label].width - x);
  const prefix = prefixAt(target, anchor);
  return [
    {
      from: at.start,
      to: at.start,
      insert: `${prefix}FB${inUnits(width, dots[anchor])},1,0,L`,
    },
  ];
};

/** The command that draws the field's barcode, like ^BC, by its index */
const barcodeIndex = ({ design, field }: Target): number | undefined =>
  field.commands.find((i) => {
    const span = design.commands[i]?.span;
    const text = span ? design.zpl.slice(span.start, span.end) : "";
    return /^[\^~]B[0-9A-Z]/i.test(text) && !/^[\^~]BY/i.test(text);
  });

/** The text of a field's data, if it has any */
const dataOf = ({ design }: Target, index: number | undefined): string => {
  const command = index === undefined ? undefined : design.commands[index];
  return command?.type === "FieldData" ? command.data : "";
};

/**
 * Whether a later barcode on the label takes its width from this field's ^BY,
 * so changing it would change that barcode too: the first later barcode
 * with no ^BY of its own comes before any that sets one
 */
const laterBarcodesRelyOn = ({ design, field, label }: Target): boolean => {
  const fields = design.labels[label].fields;
  const lastOf = (f: DesignField) => f.commands[f.commands.length - 1];
  let from = lastOf(field);
  for (const later of fields.slice(fields.indexOf(field) + 1)) {
    const to = lastOf(later);
    // A ^BY before it, in the field or between fields, sets its own width
    const sets = design.commands.some(
      (c, i) =>
        i > from &&
        i <= to &&
        c.type === "BarcodeDefaults" &&
        c.moduleWidth !== undefined
    );
    if (sets) return false;
    const isQr = later.commands.some(
      (i) => design.commands[i]?.type === "QrCode"
    );
    if (later.kind === "barcode" && !isQr) return true;
    from = to;
  }
  return false;
};

/** Change a barcode's bar width: its own ^BY, which later barcodes don't pick up */
const setBarWidth = (target: Target, value: number): TextChange[] => {
  const { design, field } = target;
  const width = Math.min(10, Math.max(1, Math.round(value)));
  const found = (property: string) =>
    lookup(design, field, "BarcodeDefaults", property);
  const before = {
    moduleWidth: found("moduleWidth")?.command.moduleWidth ?? 2,
    ratio: found("ratio")?.command.ratio ?? 3,
    height: found("height")?.command.height ?? 10,
  };
  if (before.moduleWidth === width) return [];

  const changes: TextChange[] = [];
  const own = find(target, "BarcodeDefaults");
  const ownCommand = own === undefined ? undefined : design.commands[own];
  if (ownCommand?.type === "BarcodeDefaults") {
    changes.push(editParameters(design.zpl, ownCommand, { 0: width }));
  } else {
    const index = barcodeIndex(target);
    const span = index === undefined ? undefined : design.commands[index]?.span;
    if (index === undefined || !span) return [];
    changes.push({
      from: span.start,
      to: span.start,
      insert: `${prefixAt(target, index)}BY${width}`,
    });
  }

  if (laterBarcodesRelyOn(target)) {
    const last = field.commands[field.commands.length - 1];
    const end = design.commands[last]?.span?.end;
    if (end === undefined) return [];
    const prefix = prefixAt(target, field.commands[0]);
    changes.push({
      from: end,
      to: end,
      insert: `${prefix}BY${before.moduleWidth},${before.ratio},${before.height}`,
    });
  }
  return changes;
};

/** Change one parameter of the field's barcode command */
const setBarcodeParameter = (
  target: Target,
  changes: Record<number, string | number>
): TextChange[] => {
  const index = barcodeIndex(target);
  const command =
    index === undefined ? undefined : target.design.commands[index];
  return command ? [editParameters(target.design.zpl, command, changes)] : [];
};

/** Barcode options: its own parameters, bar width, and a QR code's recovery and data */
const setBarcode = (
  target: Target,
  id: OptionId,
  value: Value
): TextChange[] => {
  const { design, dots } = target;
  const index = barcodeIndex(target);
  const command = index === undefined ? undefined : design.commands[index];
  const perUnit = index === undefined ? 1 : dots[index];
  const isQr = command?.type === "QrCode";
  const dataIndex = find(target, "FieldData");
  const prefix = QR_PREFIX.exec(dataOf(target, dataIndex))?.[0];

  switch (id) {
    case "data":
      if (!isQr) return setData(target, String(value));
      return prefix ? setData(target, String(value), prefix) : [];
    case "recovery": {
      const span =
        dataIndex === undefined ? undefined : design.commands[dataIndex]?.span;
      if (!prefix || !span) return [];
      return [
        { from: span.start + 3, to: span.start + 4, insert: String(value) },
      ];
    }
    case "magnification": {
      if (command?.type !== "QrCode" || !command.span) return [];
      const text = design.zpl.slice(command.span.start + 3, command.span.end);
      const model = text.split(",")[1]?.trim();
      const size = Math.min(100, Math.max(1, Math.round(Number(value))));
      return setBarcodeParameter(
        target,
        model ? { 2: size } : { 1: 2, 2: size }
      );
    }
    case "barWidth":
      return setBarWidth(target, Number(value));
    case "barHeight":
      return setBarcodeParameter(target, {
        1: inUnits(Math.max(1, Number(value)), perUnit),
      });
    case "textLine":
      return setBarcodeParameter(
        target,
        value === "none"
          ? { 2: "N" }
          : { 2: "Y", 3: value === "above" ? "Y" : "N" }
      );
    case "checkDigit":
      return setBarcodeParameter(target, { 4: value ? "Y" : "N" });
    case "rotation":
      return command?.type === "Code128" || ORIENTED.has(command?.type as never)
        ? setBarcodeParameter(target, { 0: String(value) })
        : [];
    default:
      return [];
  }
};

/** Change a box's size, line, color or corners: the parameters of its ^GB */
const setBox = (target: Target, id: OptionId, value: Value): TextChange[] => {
  const { design, dots } = target;
  const index = find(target, "GraphicBox");
  const command = index === undefined ? undefined : design.commands[index];
  if (index === undefined || command?.type !== "GraphicBox") return [];
  const length = (n: number) => inUnits(Math.max(1, n), dots[index]);
  const changes: Record<string, Record<number, string | number>> = {
    boxWidth: { 0: length(Number(value)) },
    boxHeight: { 1: length(Number(value)) },
    thickness: { 2: length(Number(value)) },
    color: { 3: value === "W" ? "W" : "B" },
    rounding: { 4: Math.min(8, Math.max(0, Math.round(Number(value)))) },
  };
  return id in changes
    ? [editParameters(design.zpl, command, changes[id])]
    : [];
};

/**
 * Replace a field's whole text, from its first command to its last, with ZPL
 * the person wrote. Refused, with no changes, for text that starts or ends a
 * label or changes the prefix or delimiter, and for fields that aren't
 * written in one piece from ^FO or ^FT to ^FS.
 */
const replaceRaw = (design: Design, key: number, zpl: string): TextChange[] => {
  const field = design.labels
    .flatMap((label) => label.fields)
    .find((f) => f.key === key);
  const range = field && rangeOf(design, field);
  if (!field || !range || !canRemove(field, design)) return [];
  if (changesDelimiter(design.zpl)) return [];
  if (design.zpl.charAt(range.from) !== "^") return [];
  if (/[\^~]\s*(X[AZ]|C[CDT])/i.test(zpl)) return [];
  if (design.zpl.slice(range.from, range.to) === zpl) return [];
  return [{ from: range.from, to: range.to, insert: zpl }];
};

/**
 * The changes to the ZPL that set one option of a field on a label, sorted
 * and not overlapping; empty when nothing changes. Commands the option
 * doesn't belong to keep every character as written.
 */
const setOption = (
  design: Design,
  key: number,
  label: number,
  id: OptionId,
  value: Value
): TextChange[] => {
  const field = design.labels[label]?.fields.find((f) => f.key === key);
  if (!field) return [];
  const target: Target = { design, field, label, dots: dotsPerUnit(design) };

  let changes: TextChange[] = [];
  if (id === "contents") changes = setData(target, String(value));
  else if (id === "data" || id === "recovery" || id === "magnification") {
    changes = setBarcode(target, id, value);
  } else if (id === "rotation" && field.kind === "barcode") {
    changes = setBarcode(target, id, value);
  } else if (TEXT_STYLE.has(id)) changes = setStyle(target, id, value);
  else if (id === "x" || id === "y") {
    changes = setPosition(target, id, Number(value));
  } else if (id === "block") changes = setBlock(target, Boolean(value));
  else if (field.kind === "box") changes = setBox(target, id, value);
  else changes = setBarcode(target, id, value);

  return changes
    .filter(({ from, to, insert }) => design.zpl.slice(from, to) !== insert)
    .sort((a, b) => a.from - b.from);
};

export { replaceRaw, setOption };
