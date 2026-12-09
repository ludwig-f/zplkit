"use client";

import type { NewField } from "./fields-edit";

const TOOLS: { kind: NewField; label: string }[] = [
  { kind: "text", label: "Text" },
  { kind: "code128", label: "Code 128" },
  { kind: "qr", label: "QR code" },
  { kind: "box", label: "Box" },
];

/**
 * Buttons that add a field in the middle of what's in view; it's selected
 * and its options open, ready to be dragged into place.
 */
export default function AddTools({
  onAdd,
}: {
  onAdd: (kind: NewField) => void;
}) {
  return (
    <div className="add-tools" role="group" aria-label="Add a field">
      <span className="caption">Add</span>
      {TOOLS.map(({ kind, label }) => (
        <button
          key={kind}
          type="button"
          title={`Add ${label.toLowerCase()} to the label`}
          onClick={() => onAdd(kind)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
