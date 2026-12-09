import { escapeFieldData } from "@zplkit/core";
import { editParameters } from "@zplkit/core/internal";
import type { TextChange } from "@zplkit/core/internal";
import type { DesignField } from "@zplkit/render/internal";
import type { Design } from "./fields";
import { dotsPerUnit, inUnits, moveFields } from "./move";
import { panelOf, type OptionId } from "./options";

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

/** Change the data of the field's ^FD, with ^FH and hex escapes if it needs them */
const setData = (target: Target, text: string): TextChange[] => {
  const { design } = target;
  const index = find(target, "FieldData");
  const command = index === undefined ? undefined : design.commands[index];
  if (index === undefined || command?.type !== "FieldData" || !command.span) {
    return [];
  }
  // Escapes the person wrote are never rewritten
  if (find(target, "FieldHexIndicator") !== undefined) return [];
  const { start, end } = command.span;
  const escaped = escapeFieldData(text);
  const changes: TextChange[] = [
    { from: start + 3, to: end, insert: escaped.data },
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
  else if (TEXT_STYLE.has(id)) changes = setStyle(target, id, value);
  else if (id === "x" || id === "y") {
    changes = setPosition(target, id, Number(value));
  } else if (id === "block") changes = setBlock(target, Boolean(value));

  return changes
    .filter(({ from, to, insert }) => design.zpl.slice(from, to) !== insert)
    .sort((a, b) => a.from - b.from);
};

export { setOption };
