"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import type { TransactionSpec } from "@codemirror/state";
import type { DesignField } from "@zplkit/render/internal";
import type { Problem } from "../analyze";
import type { Unit } from "../settings";
import { formatDots } from "../units";
import "./popover.css";
import { Choice, NumberField, TextField, Toggle } from "./controls";
import { claimDragId } from "./drag";
import type { Design } from "./fields";
import { designerEdit } from "./history";
import { replaceRaw, setOption } from "./option-edits";
import { focusOption, panelOf, type Option, type OptionId } from "./options";

type PopoverProps = {
  design: Design;
  field: DesignField;
  label: number;
  problems: readonly Problem[];
  unit: Unit;
  /** Where to sit, in px from the overlay's corner: next to the field, in view */
  at: { x: number; y: number };
  /** The tallest it may be, so it fits the visible bench */
  maxHeight: number;
  /** Called with its size when that changes, to place it */
  onSize: (size: { width: number; height: number }) => void;
  /** Where the editor's cursor is, if the person put it there: the option it's nearest is marked */
  cursorAt?: number;
  /** Apply an edit to the editor */
  apply: (spec: TransactionSpec) => void;
  /** Select a line of the ZPL in the editor */
  onReveal: (line: number) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** Escape in a control: back to the canvas */
  onLeave: () => void;
  /** The close button: hide the popover, keeping the field selected */
  onClose: () => void;
  onUndo: () => void;
  onRedo: () => void;
};

/** Options that are lengths in dots, which the View unit is shown for */
const LENGTHS = new Set<OptionId>([
  "x",
  "y",
  "height",
  "width",
  "barHeight",
  "boxWidth",
  "boxHeight",
  "thickness",
]);

/** Options shown side by side, with one line for both under them */
const PAIRS: [OptionId, OptionId][] = [
  ["x", "y"],
  ["height", "width"],
  ["boxWidth", "boxHeight"],
];

/**
 * The options of the one selected field, read from its ZPL and written back
 * to it a change at a time. It decides nothing itself: panelOf says what's
 * there and setOption says what a change does.
 */
export default function Popover({
  design,
  field,
  label,
  problems,
  unit,
  at,
  maxHeight,
  onSize,
  cursorAt,
  apply,
  onReveal,
  onDuplicate,
  onDelete,
  onLeave,
  onClose,
  onUndo,
  onRedo,
}: PopoverProps) {
  const box = useRef<HTMLElement>(null);
  const sizeRef = useRef(onSize);
  sizeRef.current = onSize;
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const report = () =>
      sizeRef.current({
        width: element.offsetWidth,
        height: element.offsetHeight,
      });
    report();
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const panel = useMemo(
    () => panelOf(design, field, label, problems),
    [design, field, label, problems]
  );
  const near =
    cursorAt === undefined
      ? undefined
      : focusOption(panel, design, field, cursorAt);
  // The undo step the current control's edits belong to
  const step = useRef(0);
  const begin = () => {
    step.current = claimDragId();
  };
  const change = (id: OptionId, value: string | number | boolean) => {
    const changes = setOption(design, field.key, label, id, value);
    if (changes.length === 0) return;
    step.current ||= claimDragId();
    apply(designerEdit(changes, { drag: step.current }));
  };

  const keys = (event: KeyboardEvent<HTMLElement>) => {
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onLeave();
    } else if (mod && (key === "z" || key === "y")) {
      // The editor's history has the edits, not the input's own
      event.preventDefault();
      if (key === "y" || event.shiftKey) onRedo();
      else onUndo();
    }
  };

  const hint = (...options: Option[]) => {
    if (!options.some((o) => LENGTHS.has(o.id))) return undefined;
    const shown =
      unit === "dots"
        ? ""
        : ` · ${options
            .map((o) => formatDots(Number(o.value), unit, design.dpmm))
            .join(", ")} ${unit}`;
    return <p className="hint">{`dots${shown}`}</p>;
  };

  const control = (option: Option): ReactNode => {
    const common = {
      label: option.label,
      disabled: !option.editable,
      near: near === option.id,
      onBegin: begin,
    };
    if (option.choices) {
      return (
        <Choice
          {...common}
          value={String(option.value)}
          choices={option.choices}
          onChange={(value) => change(option.id, value)}
        />
      );
    }
    if (typeof option.value === "boolean") {
      return (
        <Toggle
          {...common}
          value={option.value}
          onChange={(value) => change(option.id, value)}
        />
      );
    }
    if (typeof option.value === "number") {
      return (
        <NumberField
          {...common}
          value={option.value}
          min={option.min}
          max={option.max}
          onChange={(value) => change(option.id, value)}
        />
      );
    }
    return (
      <TextField
        {...common}
        mono={option.id === "font"}
        value={option.value}
        onChange={(value) => change(option.id, value)}
      />
    );
  };

  const rows: ReactNode[] = [];
  const done = new Set<OptionId>();
  for (const option of panel.options) {
    if (done.has(option.id)) continue;
    const pair = PAIRS.find(([first]) => first === option.id);
    const second =
      pair && panel.options.find((candidate) => candidate.id === pair[1]);
    const notes = (o: Option) =>
      (o.scope || o.note) && (
        <p className="note" key={`note-${o.id}`}>
          {o.scope && <span className="scope">{o.scope}</span>}
          {o.note}
          {o.line !== undefined && (
            <>
              {" "}
              <button
                type="button"
                className="link"
                onClick={() => onReveal(o.line!)}
              >
                Go to line {o.line}
              </button>
            </>
          )}
        </p>
      );
    if (second) {
      done.add(second.id);
      rows.push(
        <div className="group" key={option.id}>
          <div className="pair">
            {control(option)}
            {control(second)}
          </div>
          {hint(option, second)}
          {notes(option)}
          {notes(second)}
        </div>
      );
    } else {
      rows.push(
        <div className="group" key={option.id}>
          {control(option)}
          {hint(option)}
          {notes(option)}
        </div>
      );
    }
  }

  return (
    <aside
      ref={box}
      className="popover"
      aria-label={`${panel.kind} options`}
      style={{ left: at.x, top: at.y, maxHeight } as CSSProperties}
      onKeyDown={keys}
      // The popover isn't the label: its clicks are its own
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
    >
      <header>
        <span className="kind">{panel.kind}</span>
        <code>{panel.command}</code>
        <button
          type="button"
          className="link"
          onClick={() => onReveal(panel.line)}
        >
          L{panel.line}
        </button>
        <button
          type="button"
          className="close"
          aria-label="Close options"
          title="Close"
          onClick={onClose}
        >
          ×
        </button>
      </header>
      {panel.notices.map((notice, i) => (
        <div className={`field-notice is-${notice.kind}`} key={i} role="note">
          <strong>{notice.title}</strong>
          <p>{notice.text}</p>
        </div>
      ))}
      {panel.note && <p className="note whole">{panel.note}</p>}
      <div className="options">{rows}</div>
      {panel.raw !== undefined && (
        <RawZpl
          key={panel.raw}
          raw={panel.raw}
          editable={panel.canRemove}
          onApply={(zpl) => {
            const changes = replaceRaw(design, field.key, zpl);
            if (changes.length === 0) return false;
            apply(designerEdit(changes, {}));
            return true;
          }}
        />
      )}
      {!panel.canRemove && (
        <p className="note whole">
          This field can&rsquo;t be duplicated or deleted here, because it
          isn&rsquo;t written as one piece with its own position. Change it in
          the ZPL.
        </p>
      )}
      <footer>
        <button type="button" disabled={!panel.canRemove} onClick={onDuplicate}>
          Duplicate <kbd>⌘D</kbd>
        </button>
        <button
          type="button"
          className="danger"
          disabled={!panel.canRemove}
          onClick={onDelete}
        >
          Delete <kbd>⌫</kbd>
        </button>
      </footer>
    </aside>
  );
}

/** The ZPL of a field zplkit doesn't understand, to edit as it is: applied when focus leaves or on Enter */
function RawZpl({
  raw,
  editable,
  onApply,
}: {
  raw: string;
  editable: boolean;
  onApply: (zpl: string) => boolean;
}) {
  const [draft, setDraft] = useState(raw);
  const [refused, setRefused] = useState(false);
  const commit = () => {
    if (draft === raw) return;
    setRefused(!onApply(draft));
  };
  return (
    <div className="raw">
      <label>
        <span className="row-label">ZPL</span>
        <textarea
          value={draft}
          readOnly={!editable}
          spellCheck={false}
          rows={Math.min(8, draft.split("\n").length + 1)}
          onChange={(event) => {
            setDraft(event.target.value);
            setRefused(false);
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              commit();
            }
          }}
        />
      </label>
      {refused && (
        <p className="note">
          Not applied: this field can't contain ^XA or ^XZ, or change the prefix
          or delimiter.
        </p>
      )}
      {!editable && (
        <p className="note">
          This field is written in pieces, so its ZPL is edited in the editor.
        </p>
      )}
    </div>
  );
}
