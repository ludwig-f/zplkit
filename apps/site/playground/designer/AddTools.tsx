"use client";

import { useEffect } from "react";
import type { NewField } from "./fields-edit";

const TOOLS: { kind: NewField; label: string }[] = [
  { kind: "text", label: "Text" },
  { kind: "code128", label: "Code 128" },
  { kind: "qr", label: "QR code" },
  { kind: "box", label: "Box" },
];

/**
 * Pick what to add, then click the label to put it there. Escape or picking
 * the same tool again puts it down.
 */
export default function AddTools({
  tool,
  onTool,
}: {
  tool: NewField | undefined;
  onTool: (tool: NewField | undefined) => void;
}) {
  useEffect(() => {
    if (!tool) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onTool(undefined);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [tool, onTool]);

  return (
    <div className="add-tools" role="group" aria-label="Add a field">
      {TOOLS.map(({ kind, label }) => (
        <button
          key={kind}
          type="button"
          aria-pressed={tool === kind}
          title={tool === kind ? "Click the label to place it" : `Add ${label}`}
          onClick={() => onTool(tool === kind ? undefined : kind)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
