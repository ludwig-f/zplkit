import type { Command } from "@zplkit/core";
import { filledSize } from "@zplkit/render/internal";
import type { DesignField } from "@zplkit/render/internal";
import type { Problem } from "../analyze";
import { fieldAtOffset, type Design } from "./fields";
import { canRemove, rangeOf } from "./fields-edit";
import { dotsPerUnit } from "./move";
import {
  barcodeCommand,
  formatName,
  kindOf,
  lineAt,
  lineOf,
  sharing,
} from "./overlay";

type OptionId =
  | "contents"
  | "font"
  | "height"
  | "width"
  | "rotation"
  | "x"
  | "y"
  | "block"
  | "data"
  | "barHeight"
  | "barWidth"
  | "textLine"
  | "checkDigit"
  | "magnification"
  | "recovery"
  | "boxWidth"
  | "boxHeight"
  | "thickness"
  | "color"
  | "rounding";

type Option = {
  id: OptionId;
  label: string;
  value: string | number | boolean;
  editable: boolean;
  /** Why it's kept as written, or what to know about it */
  note?: string;
  /** The line a note points to */
  line?: number;
  choices?: { value: string; label: string }[];
  min?: number;
  max?: number;
  /** What an edit changes, like "Label 2 only · ^FN1" */
  scope?: string;
};

type Notice = { kind: "problem" | "shared"; title: string; text: string };

type Panel = {
  /** "Text", "Code 128", "QR code", "Box", or "Field" when not understood */
  kind: string;
  /** Like "^A0", "^BC", "^BQ", "^GB" or "^BF" */
  command: string;
  line: number;
  notices: Notice[];
  /** Contents or data first */
  options: Option[];
  /** What to know about the field as a whole, like what's kept as written */
  note?: string;
  /** The field's ZPL, for fields zplkit doesn't understand */
  raw?: string;
  understood: "full" | "partial" | "none";
  canRemove: boolean;
};

const ROTATIONS = [
  { value: "N", label: "0°" },
  { value: "R", label: "90°" },
  { value: "I", label: "180°" },
  { value: "B", label: "270°" },
];

/** Round to 2 decimals, so floats don't show */
const round = (value: number): number => Math.round(value * 100) / 100;

/** Barcodes whose first parameter is the orientation */
const ORIENTED = new Set<Command["type"]>([
  "Code39",
  "Code93",
  "Code11",
  "Codabar",
  "Interleaved2of5",
  "Ean13",
  "Ean8",
  "UpcA",
  "UpcE",
  "Pdf417",
  "MicroPdf417",
  "DataMatrix",
  "Aztec",
]);

/**
 * What a field's command setting reads as: the field's own command if it has
 * one, else the last earlier command of the type that sets it, like ^CF or ^BY
 */
const lookup = <T extends Command["type"]>(
  design: Design,
  field: DesignField,
  type: T,
  property: string | string[]
): { command: Extract<Command, { type: T }>; index: number } | undefined => {
  const properties = [property].flat();
  const has = (index: number) => {
    const command = design.commands[index] as Record<string, unknown>;
    return (
      command?.type === type &&
      properties.some((name) => command[name] !== undefined)
    );
  };
  const own = field.commands.find(has);
  // Settings like ^CF and ^BY go back to the printer's own at each ^XA
  let index = own;
  for (let i = field.commands[0] - 1; index === undefined && i >= 0; i--) {
    if (design.commands[i]?.type === "StartFormat") break;
    if (has(i)) index = i;
  }
  return index === undefined
    ? undefined
    : {
        command: design.commands[index] as Extract<Command, { type: T }>,
        index,
      };
};

type Reader = { design: Design; field: DesignField; dots: number[] };

/** A length written in ^MU units, as dots */
const lengthOf = (
  { dots }: Reader,
  found: { command: unknown; index: number } | undefined,
  property: string
): number | undefined => {
  if (!found) return undefined;
  const value = (found.command as Record<string, unknown>)[property];
  return typeof value === "number"
    ? round(value * dots[found.index])
    : undefined;
};

const ownCommand = <T extends Command["type"]>(
  { design, field }: Reader,
  type: T
): { command: Extract<Command, { type: T }>; index: number } | undefined => {
  const index = field.commands.find((i) => design.commands[i]?.type === type);
  return index === undefined
    ? undefined
    : {
        command: design.commands[index] as Extract<Command, { type: T }>,
        index,
      };
};

/** Where the field starts, in dots */
const positionOptions = (reader: Reader): Option[] => {
  const { design, field, dots } = reader;
  const index = field.commands[0];
  const origin = design.commands[index];
  const placed =
    origin?.type === "FieldOrigin" || origin?.type === "FieldTypeset";
  const at = (value: number | undefined) =>
    placed ? round((value ?? 0) * dots[index]) : 0;
  return [
    {
      id: "x",
      label: "X",
      value: at(placed ? origin.x : 0),
      editable: true,
      min: 0,
    },
    {
      id: "y",
      label: "Y",
      value: at(placed ? origin.y : 0),
      editable: true,
      min: 0,
    },
  ];
};

/** The orientation a field prints at: its own, else ^FW's, else N */
const orientationOf = (
  design: Design,
  field: DesignField,
  own: string | undefined
): string =>
  own ??
  lookup(design, field, "FieldOrientation", "orientation")?.command
    .orientation ??
  "N";

/** The characters the designer escapes under ^FH, by their hex code */
const ESCAPES = new Map([
  ["5E", "^"],
  ["7E", "~"],
  ["5F", "_"],
]);

/**
 * Field data under ^FH as the characters it prints, when every escape in it
 * is one the designer writes itself, so it can be edited and written back
 * the same way; undefined when there are others, like UTF-8 bytes
 */
const unescape = (data: string): string | undefined => {
  let known = true;
  const text = data.replace(/_([0-9A-Fa-f]{2})/g, (_, hex: string) => {
    const char = ESCAPES.get(hex.toUpperCase());
    if (char === undefined) known = false;
    return char ?? "";
  });
  return known ? text : undefined;
};

/** Text as field data under ^FH: ^, ~ and the indicator _ as hex escapes */
const escape = (text: string): string =>
  text.replace(
    /[\^~_]/g,
    (char) => `_${char.charCodeAt(0).toString(16).toUpperCase()}`
  );

/**
 * What a field's ^FH makes of its data: none, escapes the designer can edit
 * (the default indicator, and only its own escapes), or others to keep
 */
const hexOf = (
  design: Design,
  field: DesignField,
  data: string
): "none" | "editable" | "kept" => {
  const index = field.commands.find(
    (i) => design.commands[i]?.type === "FieldHexIndicator"
  );
  const command = index === undefined ? undefined : design.commands[index];
  if (command?.type !== "FieldHexIndicator") return "none";
  const plain = command.indicator === undefined || command.indicator === "_";
  return plain && unescape(data) !== undefined ? "editable" : "kept";
};

/** The contents (or a barcode's data) of a field, read as written */
const contentsOption = (
  { design, field }: Reader,
  label: number,
  id: "contents" | "data",
  name: string
): Option => {
  const index = field.commands.find(
    (i) => design.commands[i]?.type === "FieldData"
  );
  const data = index === undefined ? undefined : design.commands[index];
  const text = data?.type === "FieldData" ? data.data : "";
  const number = field.commands
    .map((i) => design.commands[i])
    .find((c) => c?.type === "FieldNumber");
  const scope =
    number?.type === "FieldNumber" && data
      ? `Label ${label + 1} only · ^FN${number.number}`
      : undefined;
  const option: Option = {
    id,
    label: name,
    value: text,
    editable: true,
    scope,
  };
  if (index === undefined) {
    return {
      ...option,
      editable: false,
      note: "This label has no contents here. They come from the label that recalls the format.",
    };
  }
  const hex = hexOf(design, field, text);
  if (hex === "kept") {
    const line = lineAt(design.zpl, design.commands[index].span?.start ?? 0);
    return {
      ...option,
      editable: false,
      line,
      note: `Kept as written: these contents use ^FH hex escapes. Edit them on line ${line}.`,
    };
  }
  if (hex === "editable") {
    return {
      ...option,
      value: unescape(text) ?? text,
    };
  }
  return option;
};

const textOptions = (reader: Reader, label: number): Option[] => {
  const { design, field } = reader;
  const byName = ownCommand(reader, "FontByName");
  const fallbackFont = lookup(design, field, "DefaultFont", "font");
  const own = ownCommand(reader, "Font") ?? byName;
  // The size comes from the field's ^A if it gives one, else the last ^CF
  // that does. The printer's own is font A, 9 by 5.
  const sized = (found: typeof own) =>
    found?.command.height !== undefined || found?.command.width !== undefined
      ? found
      : undefined;
  const sizeFrom =
    sized(own) ?? lookup(design, field, "DefaultFont", ["height", "width"]);
  const source = sizeFrom?.command as
    | { height?: number; width?: number }
    | undefined;
  const per = sizeFrom ? reader.dots[sizeFrom.index] : 1;
  // A missing height or width is the other, as the printer draws it
  const block = field.commands.some(
    (i) => design.commands[i]?.type === "FieldBlock"
  );
  const fontName = own?.command.type === "Font" ? own.command.font : undefined;
  // A bitmap font with one size left out keeps the other's magnification, not
  // its dots, so ask the renderer what it draws
  const inDots = (n: number | undefined) =>
    n === undefined ? undefined : n * per;
  const filled = filledSize(
    fontName ?? fallbackFont?.command.font ?? "A",
    { height: inDots(source?.height), width: inDots(source?.width) },
    design.dpmm
  );
  const height = source ? round(filled.height ?? 9) : 9;
  const width = source ? round(filled.width ?? 9) : 5;
  return [
    contentsOption(reader, label, "contents", "Contents"),
    {
      id: "font",
      label: "Font",
      value: byName
        ? byName.command.name
        : fontName ?? fallbackFont?.command.font ?? "A",
      editable: !byName,
      note: byName
        ? "Kept as written: this field uses a font file."
        : undefined,
    },
    { id: "height", label: "Height", value: height, editable: true, min: 10 },
    { id: "width", label: "Width", value: width, editable: true, min: 10 },
    {
      id: "rotation",
      label: "Rotation",
      value: orientationOf(design, field, own?.command.orientation),
      editable: true,
      choices: ROTATIONS,
    },
    ...positionOptions(reader),
    { id: "block", label: "Text block", value: block, editable: true },
  ];
};

const code128Options = (reader: Reader, label: number): Option[] => {
  const { design, field } = reader;
  const own = ownCommand(reader, "Code128");
  const code = own?.command;
  const heightFrom =
    code?.height !== undefined
      ? own
      : lookup(design, field, "BarcodeDefaults", "height");
  const width = lookup(design, field, "BarcodeDefaults", "moduleWidth");
  const textLine =
    code?.interpretationLine === false
      ? "none"
      : code?.interpretationLineAbove
      ? "above"
      : "below";
  return [
    contentsOption(reader, label, "data", "Data"),
    {
      id: "barHeight",
      label: "Bar height",
      value: lengthOf(reader, heightFrom, "height") ?? 10,
      editable: true,
      min: 1,
    },
    {
      id: "barWidth",
      label: "Bar width",
      value: width?.command.moduleWidth ?? 2,
      editable: true,
      min: 1,
      max: 10,
    },
    {
      id: "textLine",
      label: "Text line",
      value: textLine,
      editable: true,
      choices: [
        { value: "none", label: "None" },
        { value: "below", label: "Below" },
        { value: "above", label: "Above" },
      ],
    },
    {
      id: "rotation",
      label: "Rotation",
      value: orientationOf(design, field, code?.orientation),
      editable: true,
      choices: ROTATIONS,
    },
    ...positionOptions(reader),
    {
      id: "checkDigit",
      label: "Check digit",
      value: code?.uccCheckDigit === true,
      editable: true,
    },
  ];
};

/** The first characters of QR data that say its recovery, like "QA," */
const QR_PREFIX = /^([HQML])([AM]),/;

const qrOptions = (reader: Reader, label: number): Option[] => {
  const { field } = reader;
  const code = ownCommand(reader, "QrCode")?.command;
  const magnification = code?.magnification ?? 1;
  const modules = Math.round(field.bounds.width / magnification);
  const read = contentsOption(reader, label, "data", "Data");
  const prefix = QR_PREFIX.exec(String(read.value));
  const data: Option = prefix
    ? { ...read, value: String(read.value).slice(prefix[0].length) }
    : read.editable
    ? {
        ...read,
        editable: false,
        note: "Kept as written: these contents don't start with a recovery level like QA,.",
      }
    : read;
  return [
    data,
    {
      id: "magnification",
      label: "Size",
      value: magnification,
      editable: true,
      min: 1,
      max: 100,
    },
    {
      id: "recovery",
      label: "Recovery",
      value: prefix?.[1] ?? "Q",
      editable: Boolean(prefix) && read.editable,
      choices: ["L", "M", "Q", "H"].map((value) => ({ value, label: value })),
      note: `Model 2, ${modules} × ${modules} modules. Recovery is written at the start of the data, as ${
        prefix?.[0] ?? "QA,"
      }`,
    },
    ...positionOptions(reader),
  ];
};

const otherBarcodeOptions = (reader: Reader, label: number): Option[] => {
  const { design, field } = reader;
  const type = field.commands
    .map((i) => design.commands[i]?.type)
    .find((t) => t && ORIENTED.has(t));
  const options: Option[] = [contentsOption(reader, label, "data", "Data")];
  if (type) {
    const command = field.commands
      .map((i) => design.commands[i] as { type: string; orientation?: string })
      .find((c) => c.type === type);
    options.push({
      id: "rotation",
      label: "Rotation",
      value: orientationOf(design, field, command?.orientation),
      editable: true,
      choices: ROTATIONS,
    });
  }
  return [...options, ...positionOptions(reader)];
};

const boxOptions = (reader: Reader): Option[] => {
  const box = ownCommand(reader, "GraphicBox");
  const command = box?.command;
  const per = box ? reader.dots[box.index] : 1;
  const thickness = round((command?.thickness ?? 1) * per);
  const width = round((command?.width ?? command?.thickness ?? 1) * per);
  const height = round((command?.height ?? command?.thickness ?? 1) * per);
  return [
    { id: "boxWidth", label: "Width", value: width, editable: true, min: 1 },
    { id: "boxHeight", label: "Height", value: height, editable: true, min: 1 },
    {
      id: "thickness",
      label: "Line",
      value: thickness,
      editable: true,
      min: 1,
      note: thickness >= Math.min(width, height) ? "filled" : undefined,
    },
    {
      id: "color",
      label: "Color",
      value: command?.color ?? "B",
      editable: true,
      choices: [
        { value: "B", label: "Black" },
        { value: "W", label: "White" },
      ],
    },
    {
      id: "rounding",
      label: "Corners",
      value: command?.rounding ?? 0,
      editable: true,
      min: 0,
      max: 8,
    },
    ...positionOptions(reader),
  ];
};

/** The command at the start of a field's drawing, like ^GC, from the kinds the panel doesn't open up */
const COMMANDS: Partial<Record<DesignField["kind"], string>> = {
  box: "^GB",
  circle: "^GC",
  ellipse: "^GE",
  diagonal: "^GD",
  bitmap: "^GF",
  symbol: "^GS",
};

/** The notices on a field: its lint problems first, then that it's shared */
const noticesOf = (
  design: Design,
  field: DesignField,
  label: number,
  problems: readonly Problem[]
): Notice[] => {
  const notices: Notice[] = problems
    .filter((p) => fieldAtOffset(design, p.from)?.key === field.key)
    .map((p) => ({ kind: "problem", title: p.rule, text: p.message }));
  const { count, copies } = sharing(design, field.key);
  if (count > 1) {
    const start = design.labels[label]?.start ?? 0;
    const recall = design.commands
      .slice(start)
      .find((c) => c.type === "RecallFormat");
    const name = recall && formatName(recall);
    const change = `Position, font and size change on all ${count}.`;
    notices.push({
      kind: "shared",
      title: copies ? `Shared by ${count} copies` : `Shared by ${count} labels`,
      text: copies
        ? `Written once and printed ${count} times. ${change}`
        : `Written once${
            name ? ` in the stored format ${name}` : ""
          }. ${change}`,
    });
  }
  return notices;
};

/**
 * Read a field into what the popover shows: its options with their values,
 * which can be edited, and notices. Values come from the field's own
 * commands, or from the ^CF and ^BY in effect when it has none.
 */
const panelOf = (
  design: Design,
  field: DesignField,
  label: number,
  problems: readonly Problem[]
): Panel => {
  const reader: Reader = { design, field, dots: dotsPerUnit(design) };
  const base = {
    line: lineOf(design, field),
    notices: noticesOf(design, field, label, problems),
    canRemove: canRemove(field, design),
  };
  const kind = kindOf(design, field);
  const has = (type: Command["type"]) =>
    field.commands.some((i) => design.commands[i]?.type === type);

  if (field.kind === "text") {
    const options = textOptions(reader, label);
    const font = options.find((o) => o.id === "font");
    return {
      ...base,
      kind,
      command: `^A${font?.value ?? "0"}`,
      options,
      understood: options.every((o) => o.editable) ? "full" : "partial",
    };
  }
  if (field.kind === "barcode" && has("Code128")) {
    const options = code128Options(reader, label);
    return {
      ...base,
      kind,
      command: "^BC",
      options,
      understood: options.every((o) => o.editable) ? "full" : "partial",
    };
  }
  if (field.kind === "barcode" && has("QrCode")) {
    const options = qrOptions(reader, label);
    return {
      ...base,
      kind,
      command: "^BQ",
      options,
      understood: options.every((o) => o.editable) ? "full" : "partial",
    };
  }
  if (field.kind === "box") {
    return {
      ...base,
      kind,
      command: "^GB",
      options: boxOptions(reader),
      understood: "full",
    };
  }
  if (field.kind === "barcode") {
    const options = otherBarcodeOptions(reader, label);
    return {
      ...base,
      kind,
      command: barcodeCommand(design, field) ?? "^B",
      options,
      note: `Other options of this barcode are kept as written. Edit them on line ${base.line}.`,
      understood: "partial",
    };
  }
  if (
    field.kind === "circle" ||
    field.kind === "ellipse" ||
    field.kind === "diagonal"
  ) {
    return {
      ...base,
      kind,
      command: COMMANDS[field.kind] ?? "^G",
      options: positionOptions(reader),
      note: `The size of this shape is kept as written. Edit it on line ${base.line}.`,
      understood: "partial",
    };
  }

  // Not understood: placeholders, graphics, symbols, anything else
  const command =
    barcodeCommand(design, field) ?? COMMANDS[field.kind] ?? "^FO";
  const range = rangeOf(design, field);
  return {
    ...base,
    kind: "Field",
    command,
    options: positionOptions(reader),
    raw: range ? design.zpl.slice(range.from, range.to) : undefined,
    note: field.drawn
      ? `zplkit can't edit ${command} fields yet. You can still move it; the rest is kept exactly as written.`
      : `zplkit can't draw or edit ${command} fields yet. You can still move it; the rest is kept exactly as written. The outline on the label is an estimate.`,
    understood: "none",
  };
};

/** The option each kind of command in a field sets, for opening on it */
const OPTION_OF: Partial<Record<Command["type"], OptionId[]>> = {
  FieldData: ["contents", "data"],
  Font: ["height"],
  BarcodeDefaults: ["barWidth"],
  FieldOrigin: ["x"],
  FieldTypeset: ["x"],
  Code128: ["barHeight"],
  QrCode: ["magnification"],
  GraphicBox: ["boxWidth"],
};

/**
 * The option whose command holds a text offset, like the editor's cursor, so
 * the popover opens on what the person is looking at: the data for the
 * cursor in ^FD, the height for ^A, the bar width for ^BY, x for ^FO.
 * Nothing when the cursor is in no command that has an option in the panel.
 */
const focusOption = (
  panel: Panel,
  design: Design,
  field: DesignField,
  offset: number
): OptionId | undefined => {
  const spanOf = (index: number) => design.commands[index]?.span;
  // Inside a command first; then the end of the data, where typing goes;
  // then between commands, the one it starts, else the one it ends
  const index = [
    (i: number) => {
      const span = spanOf(i);
      return span && offset > span.start && offset < span.end;
    },
    (i: number) =>
      design.commands[i]?.type === "FieldData" && spanOf(i)?.end === offset,
    (i: number) => spanOf(i)?.start === offset,
    (i: number) => spanOf(i)?.end === offset,
  ]
    .map((matches) => field.commands.find(matches))
    .find((found) => found !== undefined);
  if (index === undefined) return undefined;
  return OPTION_OF[design.commands[index].type]?.find((id) =>
    panel.options.some((option) => option.id === id)
  );
};

export type { Notice, Option, OptionId, Panel };
export {
  escape,
  focusOption,
  hexOf,
  lookup,
  ORIENTED,
  panelOf,
  QR_PREFIX,
  unescape,
};
