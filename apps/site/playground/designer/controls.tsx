"use client";

import { useState } from "react";
import type { ChangeEvent, KeyboardEvent, ReactNode } from "react";

/**
 * The popover's controls. They only report what the person did: each sends
 * onChange as they type or click, and commits nothing else. `onBegin` is
 * called when a run of edits starts (focus, or a click), so the popover can
 * give it an undo step of its own.
 */

type Common = {
  label: string;
  disabled?: boolean;
  /** The option the editor's cursor is nearest to */
  near?: boolean;
  onBegin: () => void;
};

const Row = ({
  label,
  near,
  children,
}: {
  label: string;
  near?: boolean;
  children: ReactNode;
}) => (
  <label className="row" data-near={near ? "" : undefined}>
    <span className="row-label">{label}</span>
    {children}
  </label>
);

type NumberFieldProps = Common & {
  value: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
};

/** A number with − and + steppers; arrows step by 1, with Shift by 10 */
const NumberField = ({
  label,
  value,
  min,
  max,
  disabled,
  near,
  onBegin,
  onChange,
}: NumberFieldProps) => {
  // What's typed, while it's being typed: it may not be a number yet
  const [draft, setDraft] = useState<string>();
  const clamp = (n: number) =>
    Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  const step = (by: number) => {
    onChange(clamp(Math.round((value + by) * 100) / 100));
  };
  const input = (event: ChangeEvent<HTMLInputElement>) => {
    setDraft(event.target.value);
    const text = event.target.value.trim();
    if (text !== "" && Number.isFinite(Number(text))) onChange(Number(text));
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    const by = event.shiftKey ? 10 : 1;
    if (event.key === "ArrowUp") step(by);
    else if (event.key === "ArrowDown") step(-by);
    else return;
    event.preventDefault();
  };
  return (
    <Row label={label} near={near}>
      <span className="number">
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Decrease ${label.toLowerCase()}`}
          disabled={disabled || (min !== undefined && value <= min)}
          onClick={() => {
            onBegin();
            step(-1);
          }}
        >
          −
        </button>
        <input
          inputMode="decimal"
          value={draft ?? String(value)}
          disabled={disabled}
          onFocus={onBegin}
          onChange={input}
          onBlur={() => setDraft(undefined)}
          onKeyDown={keys}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Increase ${label.toLowerCase()}`}
          disabled={disabled || (max !== undefined && value >= max)}
          onClick={() => {
            onBegin();
            step(1);
          }}
        >
          +
        </button>
      </span>
    </Row>
  );
};

type TextFieldProps = Common & {
  value: string;
  mono?: boolean;
  onChange: (value: string) => void;
};

/** A line of text, like a field's contents */
const TextField = ({
  label,
  value,
  mono,
  disabled,
  near,
  onBegin,
  onChange,
}: TextFieldProps) => (
  <Row label={label} near={near}>
    <input
      className={mono ? "text mono" : "text"}
      value={value}
      disabled={disabled}
      spellCheck={false}
      onFocus={onBegin}
      onChange={(event) => onChange(event.target.value)}
    />
  </Row>
);

type ChoiceProps = Common & {
  value: string;
  choices: { value: string; label: string }[];
  onChange: (value: string) => void;
};

/** One of a few choices, side by side */
const Choice = ({
  label,
  value,
  choices,
  disabled,
  near,
  onBegin,
  onChange,
}: ChoiceProps) => (
  <div className="row" data-near={near ? "" : undefined}>
    <span className="row-label" id={`choice-${label}`}>
      {label}
    </span>
    <span
      className="choice"
      role="radiogroup"
      aria-labelledby={`choice-${label}`}
    >
      {choices.map((choice) => (
        <button
          key={choice.value}
          type="button"
          role="radio"
          aria-checked={choice.value === value}
          disabled={disabled}
          onClick={() => {
            onBegin();
            onChange(choice.value);
          }}
        >
          {choice.label}
        </button>
      ))}
    </span>
  </div>
);

type ToggleProps = Common & {
  value: boolean;
  onChange: (value: boolean) => void;
};

/** On or off */
const Toggle = ({
  label,
  value,
  disabled,
  near,
  onBegin,
  onChange,
}: ToggleProps) => (
  <div className="row" data-near={near ? "" : undefined}>
    <span className="row-label" id={`toggle-${label}`}>
      {label}
    </span>
    <button
      type="button"
      role="switch"
      className="toggle"
      aria-checked={value}
      aria-labelledby={`toggle-${label}`}
      disabled={disabled}
      onClick={() => {
        onBegin();
        onChange(!value);
      }}
    />
  </div>
);

export { Choice, NumberField, TextField, Toggle };
