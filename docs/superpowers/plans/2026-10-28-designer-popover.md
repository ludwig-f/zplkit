# Visual Designer: Field Popover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Selecting one field opens a popover beside the label with every option for its kind (text, Code 128 and other barcodes, QR code, box), notices for problems, shared fields and what's kept as written, the raw ZPL of fields zplkit doesn't understand, and Duplicate and Delete. Part 2 of 3; part 1 (the canvas) is PR #28.

**Architecture:** Two pure modules decide everything: `options.ts` reads a field into a `Panel` (its options, their values, which are editable, and notices), and `option-edits.ts` turns one option change into the engine's smallest `TextChange` list. A thin `Popover.tsx` renders a `Panel` and sends each change through the editor's `apply()` with `designerEdit`, giving each focused control its own drag id so a burst of typing in one field is one undo step.

**Tech Stack:** React 19, CodeMirror 6, Vitest (Node), the designer engine and canvas on `release/2.5`.

**Spec:** `docs/superpowers/specs/2026-10-28-visual-designer-design.md` ("Editing options", "Fields the designer doesn't fully understand", "Several labels"). **Visual design:** `/private/tmp/claude-501/-Users-ludde/aeb936e7-881e-490f-8c0d-ccdc1bb508ad/scratchpad/design2/zplkit Designer.dc.html`, sections 1a (text popover), 2a (Code 128, focused on the option nearest the cursor), 4a (QR), 4b (box), 4c (partly understood), 4d (not understood), 6a (problem notice), 7a (shared field and `^FN` contents); notes in `scratchpad/design2-notes.md`. Reference only.

## Global Constraints

- The ZPL is the source of truth: every option change is a `TextChange` list from `option-edits.ts`, applied through the editor's `apply()` with `designerEdit`; commands the change doesn't target keep every character as written.
- Never rewrite what isn't understood: an option zplkit can't edit safely is shown read-only with a one-line note and a link to its line, never guessed.
- Sizes and positions are shown and edited in dots, because that's what the ZPL holds (written in the label's `^MU` units by the engine); the View unit shows underneath, e.g. `dots · 3.8, 30.8 mm`.
- One undo step per edit session: each control gets a drag id when it gains focus (or per click for buttons and steppers), so typing a word in Contents undoes in one step.
- Layout from the design: header (kind, command, line link), notices, options with contents first, then Duplicate (⌘D) and Delete (⌫). The popover docks in the bench's right gutter beside the field and never covers the label; it steps aside during a drag; with several fields selected there's no popover.
- Colors from the site tokens (`--zk-view`, `--zk-warn`, …) in light and dark; the popover is page chrome, not paper.
- No em dashes in copy. Don't name other ZPL renderers or designers.
- Checks before every commit, with `set -o pipefail`: `pnpm -s -r --filter "./packages/*" build`, `pnpm -r test`, `pnpm -s format:check`, `pnpm -s lint`, `pnpm -s commands --check`, `(cd apps/site && pnpm -s typecheck)`.
- Commits signed: `HUSKY=0 git -c user.email=ludwig@fingal.dev commit -S`, scope `feat(site)`.
- UI tasks end with a controller check in the browser on http://127.0.0.1:5181/viewer.

## Review Focus

- **Contents with `^` or `~`:** typing them writes `^FH` and hex escapes (`escapeFieldData` from `@zplkit/core`), so the label prints what was typed. Test in Task 2.
- **A field whose size or font comes from `^CF`:** changing its height gives it its own `^A` with the current font, orientation and width, and leaves `^CF` alone for the other fields. Test in Task 2.
- **Changing bar width with `^BY` set before the field:** the field gets its own `^BY`, and later barcodes keep the old module width. Test in Task 3.
- **A stored-format field's contents:** editing Contents on label 2 changes that label's `^FN` data only. Test in Task 4.
- **Typing fast in Contents:** each keystroke edits the text, the label redraws, and one Cmd-Z undoes the whole word. Checked in Task 6.

---

### Task 1: Reading a field into a panel

**Files:**
- Create: `apps/site/playground/designer/options.ts`
- Test: `apps/site/playground/designer/options.test.ts`

**Interfaces:**
- Consumes: `Design`, `DesignField`, `spansOf`, `fieldAtOffset` (fields.ts); `sharing`, `tagOf`, `problemKeys` (overlay.ts); `canRemove` (fields-edit.ts); `Problem` (../analyze.ts).
- Produces:

```ts
type OptionId =
  | "contents" | "font" | "height" | "width" | "rotation" | "x" | "y" | "block"
  | "data" | "barHeight" | "barWidth" | "textLine" | "checkDigit"
  | "magnification" | "recovery"
  | "boxWidth" | "boxHeight" | "thickness" | "color" | "rounding";
type Option = {
  id: OptionId;
  label: string;           // e.g. "Contents", "Bar width"
  value: string | number | boolean;
  editable: boolean;
  note?: string;           // e.g. "Kept as written: these contents use ^FH hex escapes. Edit them on line 22."
  line?: number;           // line the note points to
  choices?: { value: string; label: string }[];  // e.g. rotation 0°/90°/180°/270° as N/R/I/B
  min?: number; max?: number;
  scope?: string;          // e.g. "Label 2 only · ^FN1" on a stored-format field's contents
};
type Notice = { kind: "problem" | "shared"; title: string; text: string };
type Panel = {
  kind: string;            // "Text", "Code 128", "QR code", "Box", or "Field" when not understood
  command: string;         // "^A0", "^BC", "^BQ", "^GB", "^BF"
  line: number;
  notices: Notice[];
  options: Option[];       // contents or data first, position last
  raw?: string;            // the field's ZPL, for fields zplkit doesn't understand
  understood: "full" | "partial" | "none";
  canRemove: boolean;
};
panelOf(design: Design, field: DesignField, label: number, problems: Problem[]): Panel
```

Options per kind (values read from the field's own commands, or the effective `^CF`/`^BY` defaults when it has none, marked editable):

| Kind | Options |
|---|---|
| Text (`^A` or `^CF` default) | contents, font, height, width, rotation, x, y, block (`^FB` on or off) |
| Code 128 (`^BC`) | data, barHeight, barWidth (`^BY`), textLine (`none`/`below`/`above`), rotation, x, y, checkDigit |
| Other barcodes | data, rotation, x, y; anything else kept as written with a note |
| QR (`^BQ`) | data (without the `QA,` prefix), magnification (1 to 100), recovery (`L`/`M`/`Q`/`H`), x, y; note "Model 2, 25 × 25 modules. Recovery is written at the start of the data, as QA," with the real module count |
| Box (`^GB`) | boxWidth, boxHeight, thickness (note "filled" when it's at least the shorter side), color (`B`/`W`), rounding (0 to 8), x, y |
| Not understood (Raw, placeholders, `^GF`, …) | x, y; `raw` set; the shared note "zplkit can't draw or edit ^BF fields yet. You can still move it; the rest is kept exactly as written. The outline on the label is an estimate." (drawn fields say "edit" only) |

Notices: a lint problem on the field (`problemKeys`) gives `{ kind: "problem", title: rule, text: message }` first; a shared field gives `{ kind: "shared", title: "Shared by 3 labels" | "Shared by 6 copies", text: "Written once in the stored format R:PRODUCT.ZPL. Position, font and size change on all 3." }` (copies: "Written once and printed 6 times. Position, font and size change on all 6.").

- [ ] **Step 1: Write the failing tests:** a text field gives the options in the table's order with its `^A` values; contents of a `^FH` field are read-only with the note and its line (design 4c); a Code 128 reads height, `^BY` bar width (from `^BY` before the field), text line from its Y/N parameters; a QR splits `QA,data` into recovery Q and data; a box says "filled" when thickness ≥ the shorter side; a `^B4` field is `understood: "none"` with `raw` and the note; a field with a lint problem has it as the first notice; the stored-format field on label 1 has the shared notice and contents scoped "Label 2 only · ^FN1" when read on label 1 (0-based index 1).
- [ ] **Step 2: Run them to see them fail:** `cd apps/site && pnpm -s vitest --run playground/designer/options.test.ts`
- [ ] **Step 3: Implement `panelOf`.**
- [ ] **Step 4: Run them to see them pass.**
- [ ] **Step 5: Commit** `feat(site): designer reads a field's options`

---

### Task 2: Editing text options

**Files:**
- Create: `apps/site/playground/designer/option-edits.ts`
- Test: `apps/site/playground/designer/option-edits.test.ts`

**Interfaces:**
- Consumes: `editParameters`, `TextChange` (`@zplkit/core/internal`); `escapeFieldData` (`@zplkit/core`); `moveFields`, `inUnits` (move.ts); `OptionId`, `panelOf` (Task 1).
- Produces: `setOption(design: Design, key: number, label: number, id: OptionId, value: string | number | boolean): TextChange[]` (sorted, non-overlapping; empty when nothing changes). Tasks 3 and 4 add the other kinds to the same function.

Text rules:
- contents: replace the `^FD` data; if the new text holds the label's prefix characters, write it with `escapeFieldData` and add `^FH` before `^FD` when the field has none; a `^FH` field's contents aren't editable (Task 1), so this never rewrites existing escapes.
- font, height, width, rotation: edit the field's own `^A` (font is parameter 0's first character, rotation its second, height 1, width 2); a field without its own `^A` gets `^A{font}{rotation},{height},{width}` inserted before its `^FD`, from the effective `^CF` values with the one change applied. Heights and widths are at least 10 dots, written in the label's units.
- x, y: an absolute position, applied as `moveFields` by the difference from the current written position.
- block: on inserts `^FB{width},1,0,L` before `^FD`, where width runs from the field's x to the label's right edge; off removes the field's `^FB`.

- [ ] **Step 1: Write the failing tests:** contents `Hi` → `Hello` changes only the data; contents `A^B` on `^FO10,10^A0N,30^FDHi^FS` gives `^FO10,10^A0N,30^FH^FDA_5EB^FS` (Review Focus); height 60 on `^A0N,30,30` gives `^A0N,60,30`; rotation `R` gives `^A0R,30,30`; height 60 on a field under `^CF0,30` without its own `^A` inserts `^A0N,60,…` before its `^FD` and leaves `^CF0,30` as is (Review Focus); x 50 on `^FO10,10` gives `^FO50,10`; block on gives `^FB…,1,0,L` with the computed width, off removes it.
- [ ] **Step 2–4:** fail, implement, pass (`playground/designer/option-edits.test.ts`).
- [ ] **Step 5: Commit** `feat(site): designer edits text options`

---

### Task 3: Editing barcode and QR options

**Files:**
- Modify: `apps/site/playground/designer/option-edits.ts`
- Test: `apps/site/playground/designer/option-edits.test.ts`

**Interfaces:**
- Consumes: Task 2's `setOption`.
- Produces: `setOption` handles data, barHeight, barWidth, textLine, checkDigit, rotation for barcodes, and data, magnification, recovery for QR codes.

Rules:
- data: replace the `^FD` data like contents (escaping the same way); for QR, keep the field's `QA,` prefix and replace what follows.
- barHeight, textLine (`none` → interpretation N; `below` → Y,N; `above` → Y,Y), checkDigit, rotation: the `^BC` parameters (0 orientation, 1 height, 2 interpretation line, 3 above, 4 UCC check digit).
- barWidth: if the field has its own `^BY` between its position and `^FS`, edit its module width; otherwise insert `^BY{width}` right before the barcode command, and when a later field on the same label draws a barcode without its own `^BY`, insert `^BY{old module width},{old ratio},{old height}` right after this field's `^FS` so those keep their width.
- magnification: the `^BQ` parameter 2, 1 to 100. recovery: the first character of the `^FD` data's prefix (`QA,` → `HA,`).

- [ ] **Step 1: Write the failing tests:** bar height 100 on `^BCN,60` gives `^BCN,100`; text line above gives `^BCN,60,Y,Y`; bar width 4 on `^BY3^FO10,10^BCN,60^FD1^FS^FO10,100^BCN,60^FD2^FS` gives `^BY3^FO10,10^BY4^BCN,60^FD1^FS^BY3,…^FO10,100^BCN,60^FD2^FS` and the second barcode's module width stays 3 when designed again (Review Focus); bar width on a field with its own `^BY` edits it; QR data `new` on `^FDQA,old` gives `^FDQA,new`; recovery H gives `^FDHA,old`; magnification 6 gives `^BQN,2,6`.
- [ ] **Step 2–4:** fail, implement, pass.
- [ ] **Step 5: Commit** `feat(site): designer edits barcode and QR options`

---

### Task 4: Boxes, stored-format contents and raw ZPL

**Files:**
- Modify: `apps/site/playground/designer/option-edits.ts`
- Test: `apps/site/playground/designer/option-edits.test.ts`

**Interfaces:**
- Produces: `setOption` handles boxWidth, boxHeight, thickness, color, rounding; contents and data of a stored-format field edit the recalling label's `^FN` data (the label is `setOption`'s `label`); and `replaceRaw(design: Design, key: number, zpl: string): TextChange[]` replaces a field's whole text (from its first to its last command) with the given ZPL, returning `[]` when the new text contains `^XA`/`^XZ` or changes the prefix or delimiter (same checks as pasteField).

- [ ] **Step 1: Write the failing tests:** box width 200 gives `^GB200,…`; color W gives `^GB…,…,…,W`; rounding 3 gives the fifth parameter 3; on the stored-format ZPL from the engine tests, contents `New` on label 1 changes only the second label's `^FN1^FD…` data (Review Focus); `replaceRaw` on a `^B4` field replaces its text and refuses `^XZ`.
- [ ] **Step 2–4:** fail, implement, pass.
- [ ] **Step 5: Commit** `feat(site): designer edits boxes, stored-format contents and raw ZPL`

---

### Task 5: The popover

**Files:**
- Create: `apps/site/playground/designer/Popover.tsx`, `apps/site/playground/designer/popover.css`, `apps/site/playground/designer/controls.tsx` (number field with − and + steppers, segmented choices, toggle, text field, all sending `onChange` on input and committing nothing else)
- Modify: `apps/site/playground/designer/DesignOverlay.tsx` (render the popover for a single selection, not during a drag), `apps/site/playground/Viewer.tsx` (pass problems and the label size for docking)
- Test: `apps/site/playground/designer/options.test.ts` (one pure helper below)

**Interfaces:**
- Consumes: `panelOf`, `setOption`, `replaceRaw`; the editor's `apply`, `select`; `designerEdit`; `keyEdit` for Duplicate and Delete.
- Produces: `focusOption(panel: Panel, design: Design, field: DesignField, offset: number): OptionId | undefined` in options.ts: the option whose command holds the editor's cursor (cursor in `^FD` → contents or data; in `^A` → height; in `^BY` → barWidth; in `^FO` → x), so the popover opens focused there (design 2a). Test it.
- Behavior: docks in the bench's right gutter level with the field, never over the label; header shows kind, command and a line link that selects the line in the editor; notices, then options, then Duplicate and Delete (Delete disabled when `canRemove` is false). Positions and sizes say `dots` with the View unit underneath. Each control gets a fresh drag id on focus (steppers and segmented buttons per click), and its changes go through `apply(designerEdit(setOption(…), { drag }))`. Not understood: position plus a monospaced ZPL box applied on blur or Enter through `replaceRaw`. Escape in a control returns focus to the canvas.
- [ ] **Step 1: Write the failing `focusOption` tests**, then implement it.
- [ ] **Step 2: Build the popover and wire it**, keeping decisions in Tasks 1 to 4's modules.
- [ ] **Step 3: Run all checks and commit** `feat(site): designer field popover`

---

### Task 6: Check in the browser and polish (controller)

- [ ] **Check in the browser:** Shipping label: select a text field, change contents (type a word, one Cmd-Z undoes it), font, size, rotation, block; select the barcode, change height, bar width (the other barcodes don't change), text line; a QR code's recovery and size; the logo box's size, line, color and corners; a `^B4` field's raw ZPL; a field with a problem shows it on top; Numbered boxes and a stored format show the shared notice and scoped contents; the cursor on a `^FD` line opens the popover on Contents; dark mode; keyboard only (Tab through the popover, Escape back to the canvas).
- [ ] **Fix what the check finds** through the task loop, then the whole-branch review.

## Later

Part 3: adding fields (right-click menu, Add button with a placeholder, paste and copy), the template text `^A0N,30,30^FDTEXT`, phones (tap, nudge bar, options sheet, Show on label), and docs for the designer. Also from part 1: hollow boxes and frames hit only near their stroke, Tab between fields on the canvas.
