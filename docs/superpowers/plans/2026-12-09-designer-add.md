# Visual Designer Part 3: Adding, Pasting, Phones, Docs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let people add fields and paste field ZPL onto the label, edit a selected field on phones, and read how the designer works in the docs.

**Architecture:** The engine already has `addField` and `pasteField` (`designer/fields-edit.ts`, tested). This plan wraps them so a placement also says where the new field starts (to select it), hardens paste against text that isn't a field, and wires both to the overlay: an armed tool from a strip in the bench corner, and the paste event. On phones the popover becomes a bottom sheet. Docs are one new guide page.

**Tech Stack:** Next.js 16 / React 19 app in `apps/site`, CodeMirror 6, Vitest. Branch `feat/designer-add`, from `release/2.5`.

**Spec:** `docs/superpowers/specs/2026-10-28-visual-designer-design.md` (sections "Adding, removing, undoing", "Constraints: Phones", "To code"). Decisions made with the user on 2026-12-09, which refine the spec: add with a tool strip then a click (no right-click menu); the old "click copies `^FO`" behavior is dropped; phones get select and edit in a bottom sheet only (no dragging, no adding).

## Global Constraints

- ZPL text is the source of truth. Every edit is a `TextChange[]` applied through `apply(designerEdit(changes, { drag }))`, one undo step per action.
- No em dashes in copy. Other ZPL renderers or designers aren't named on the site.
- Silent rewrites are an anti-goal: never reformat or reorder text the person didn't touch.
- The designer never writes ZPL the printer reads differently from what the canvas shows: refuse (`[]`) rather than guess.
- Phones: tabs Editor / Preview / Problems stay; the breakpoint is `max-width: 860px`.
- Run before each commit: `pnpm -s format:check && pnpm -s lint` and `pnpm -r test` from the repo root, `pnpm -s tsc --noEmit` in `apps/site`.

## Review Focus

- Adding on a label drawn in `^MUM` or `^MUI` units: the click point is converted to those units (Task 1 test).
- Adding when the engine refuses (changed delimiter via `^CD`/`^CC`, no `^XZ`): the person is told, nothing is written (Task 1 test, Task 2 notice).
- Pasting text that is not a field (a word, a URL, a whole `^XA…^XZ`): nothing is inserted and the browser's own paste is not blocked (Task 3 test).
- Pasting while typing in a popover field or the editor: the designer ignores it (Task 3, browser check).
- Adding on the second label of several: the field goes on that label only (Task 1 test).

---

### Task 1: Placing a field and knowing where it starts

**Files:**
- Modify: `apps/site/playground/designer/fields-edit.ts` (add `addFieldAt`, `pasteFieldAt`; harden `pasteField`)
- Test: `apps/site/playground/designer/fields-edit.test.ts`

**Interfaces:**
- Consumes: existing `addField(design, label, kind: NewField, x, y): TextChange[]` and `pasteField(design, label, zpl, x, y): TextChange[]`; `selectAtOffset` and `fieldAtOffset` from `selection.ts`; `parseDesign`/`designOf` as the existing tests build a `Design`.
- Produces: `addFieldAt(design, label, kind, x, y): Placed | undefined` and `pasteFieldAt(design, label, zpl, x, y): Placed | undefined`, where `type Placed = { changes: TextChange[]; selectAt: number }` and `selectAt` is the offset in the new text where the new field's `^FO`/`^FT` begins. `undefined` means refused.

- [ ] **Step 1: Write the failing tests** in `fields-edit.test.ts`:
  - `addFieldAt text returns the offset of the new ^FO`: apply `changes` to the zpl, assert `next.slice(selectAt, selectAt + 3) === "^FO"` and that re-parsing, `fieldAtOffset(design(next), selectAt)` is a text field.
  - `addFieldAt converts the point to ^MUM units`: zpl `^XA^MUM^FO0,0^FDa^FS^XZ` at dpmm 8, point (80, 40) gives `^FO10,5` in the text.
  - `addFieldAt adds to the second label only`: two `^XA…^XZ` blocks, label 1, the text lands after the second `^XA`.
  - `addFieldAt is undefined after a ^CD` (reuse the existing `^CD` fixture) and `is undefined without a ^XZ` (`^XA^FO1,1^FDa^FS`).
  - `pasteFieldAt moves the pasted ^FO to the point and returns its offset`.
  - `pasteFieldAt refuses text that is not a field`: `"hello"`, `"https://zplkit.fingal.dev"`, `"^XA^FO1,1^FDa^FS^XZ"` and `""` all give `undefined`.
  - `pasteFieldAt refuses a field without ^FS`: it needs an `^FO` or `^FT` **and** a `^FS`, so `"^FO10,10^FDhi"` is `undefined`.
- [ ] **Step 2: Run** `pnpm -s vitest --run playground/designer/fields-edit.test.ts` from `apps/site`. Expected: the new tests FAIL (functions not exported).
- [ ] **Step 3: Implement** `addFieldAt` and `pasteFieldAt` in `fields-edit.ts` and export them with `type Placed`. Both call the existing function, return `undefined` for an empty change list, and use `changes[0].from` as `selectAt` (the new text starts at the insert point). Harden `pasteField`: after the existing refusals, return `[]` unless the parsed commands contain a `FieldOrigin` or `FieldTypeset` and a `FieldSeparator`.
- [ ] **Step 4: Run** the same command plus the whole file's older tests. Expected: PASS, nothing older broken.
- [ ] **Step 5: Commit** `feat(site): adding and pasting a field report where the new field starts`.

### Task 2: Add tools on the label; drop click-to-copy

**Files:**
- Create: `apps/site/playground/designer/AddTools.tsx` (the tool strip)
- Modify: `apps/site/playground/Viewer.tsx`, `apps/site/playground/designer/DesignOverlay.tsx`, `apps/site/playground/styles.css`, `apps/site/playground/designer/overlay.css`
- Test: browser check (the click wiring is DOM; the logic is Task 1's)

**Interfaces:**
- Consumes: `addFieldAt`, `Placed`, `NewField` (Task 1); `designerEdit`, `claimDragId` (existing); overlay's `locate(event)`, `apply`, `onSelectAt`.
- Produces: `AddTools({ tool, onTool }: { tool: NewField | undefined; onTool: (tool: NewField | undefined) => void })`. `DesignOverlay` gains props `tool: NewField | undefined`, `onTool: (tool: NewField | undefined) => void`, `onNotice: (text: string) => void`, and loses `onPick`.

- [ ] **Step 1: Remove click-to-copy.** In `Viewer.tsx` delete `originAt`, `pick`, the `onPick={pick}` prop and the "Right-click for ^FO" status hint (around lines 540-555 and 805-810); in `DesignOverlay.tsx` delete the `onPick` prop, the `pointerDown` branch that calls it, and `contextMenu`'s use of it (right-click then falls through to the browser's menu everywhere; keep the "no menu mid-drag" guard). Run `pnpm -s tsc --noEmit` and fix leftover references.
- [ ] **Step 2: Implement `AddTools`** in `designer/AddTools.tsx`: a `role="group" aria-label="Add a field"` strip of four toggle buttons (Text, Code 128, QR, Box) with `aria-pressed`, clicking the armed one disarms. Place it in the bench pane's corner beside the zoom buttons (render it from `Viewer.tsx` next to `ZoomControls`; style `.add-tools` in `styles.css` like `.zoom-controls`, bottom-left offset past the zoom buttons). Hidden at `max-width: 860px`.
- [ ] **Step 3: Armed placement in `DesignOverlay`.** While `tool` is set, a press on a label (empty space or over a field) calls `addFieldAt(design, label, tool, floor(at.x), floor(at.y))` with the point clamped to the label; on a result apply `designerEdit(changes, { drag: claimDragId() })`, call `onSelectAt(selectAt)`, then `onTool(undefined)`. On `undefined` call `onNotice("Can't add a field here: this label changes the command prefix or has no ^XZ.")` and keep the tool armed. `Escape` while armed disarms (before the existing Escape handling). While armed the overlay shows `cursor: crosshair` (`.designer[data-tool]`).
- [ ] **Step 4: Browser check** against a production build (`next build` twice, the first run stops on a vulnerability notice, then `next start -p 5182`): arm each tool and click empty space, the field appears, is selected, its popover opens, one Cmd+Z removes it; a label with `^CD` shows the notice; Escape disarms. Run the Global Constraints checks.
- [ ] **Step 5: Commit** `feat(site): add text, barcodes, QR codes and boxes from a tool strip`.

### Task 3: Paste a field onto the label

**Files:**
- Modify: `apps/site/playground/designer/DesignOverlay.tsx`
- Test: covered by Task 1's `pasteFieldAt` tests; browser check for the event wiring

**Interfaces:**
- Consumes: `pasteFieldAt` (Task 1); `onSelectAt`, `onNotice` (Task 2).
- Produces: a `paste` handler on the designer root.

- [ ] **Step 1: Track the pointer.** In `DesignOverlay`, keep a ref `lastPoint: { label: number; x: number; y: number } | undefined` updated in `pointerMove` from `locate(event)`; cleared on `pointerLeave`.
- [ ] **Step 2: Implement `onPaste` on the root `<div className="designer">`.** Ignore when `event.target` is inside `input, textarea, [contenteditable]` (popover fields bubble paste here). Read `event.clipboardData.getData("text/plain")`; call `pasteFieldAt(design, label, text, x, y)` with `lastPoint` or, without one, the selected label at (20, 20). On a result `event.preventDefault()`, apply the edit as one undo step, `onSelectAt(selectAt)`. On `undefined` do nothing and do **not** `preventDefault`, so the browser's paste is unaffected; if the text contains `^FO` or `^FT` show `onNotice("That ZPL can't be pasted as a field.")`.
- [ ] **Step 3: Browser check:** copy `^FO10,10^A0N,40^FDHi^FS` from the editor, click the label so the designer has focus, move the pointer, paste: the field lands under the pointer and is selected; pasting `hello` does nothing; pasting inside the popover's Contents input pastes text into it.
- [ ] **Step 4: Run** the Global Constraints checks, **Commit** `feat(site): paste a field's ZPL onto the label`.

### Task 4: Phones: the popover as a bottom sheet

**Files:**
- Modify: `apps/site/playground/designer/popover.css`, `apps/site/playground/styles.css`, `apps/site/playground/Viewer.tsx`

**Interfaces:**
- Consumes: existing `popoverOpen` in `Viewer.tsx`; the popover's inline `left/top/max-height`.
- Produces: class `sheet-open` on `.bench-area` while a single field is selected, its popover is open and the preview isn't frozen.

- [ ] **Step 1: Replace** the `@media (max-width: 860px) { .designer .popover { display: none } }` rule with a sheet: `position: fixed; left: 0; right: 0; bottom: 0; top: auto !important; width: auto; max-height: 55dvh !important; border-radius: 12px 12px 0 0; padding-bottom: calc(14px + env(safe-area-inset-bottom))` (the inline `left/top/max-height` from desktop placement are overridden with `!important`). Controls get `min-height: 44px` touch targets.
- [ ] **Step 2: Room for the sheet.** In `Viewer.tsx` add `sheet-open` to `.bench-area` per the Interfaces block; in `styles.css` under the phone media query `.bench-area.sheet-open .bench { padding-bottom: 55dvh }` so the label scrolls clear of the sheet.
- [ ] **Step 3: Browser check** with the page resized to 390 by 844 (`resize_page`, then the Preview tab): tap a field, the sheet opens at the bottom, editing Contents updates the label, × closes it, tapping empty space closes it, the add strip and zoom-by-wheel are not shown, dragging does not move fields (touch only selects). State in the report that this is emulation, not a device.
- [ ] **Step 4: Run** the Global Constraints checks, **Commit** `feat(site): the field popover is a bottom sheet on phones`.

### Task 5: Designer docs

**Files:**
- Create: `apps/site/content/docs/(guides)/viewer.mdx`
- Modify: `apps/site/content/docs/(guides)/meta.json` (add `"viewer"` after `"rendering"`), `apps/site/content/docs/index.mdx` (link the new page from the viewer sentence at line 38)

**Interfaces:**
- Consumes: the finished behavior of Tasks 1 to 4 and parts 1 and 2 (selection, move and resize, align, popover options, copies, problems, undo, zoom and pan, adding, paste, phones, export).
- Produces: a guide at `/docs/viewer` titled "Designing in the viewer".

- [ ] **Step 1: Write `viewer.mdx`** with sections: what it is (the text is the source; edits are smallest changes, nothing is reformatted), selecting, moving and resizing (keys, snapping, align), the options popover, adding and pasting, several labels and shared fields, problems on the label, zoom and pan, undo, phones, and getting the label into code (Show code). Match the other guides' frontmatter and tone; no em dashes; no other designers named.
- [ ] **Step 2: Add** to `meta.json` and link from `index.mdx`.
- [ ] **Step 3: Verify:** `next build` (twice, see Task 2) lists `/docs/viewer`; open it in the browser and check the links.
- [ ] **Step 4: Run** the Global Constraints checks, **Commit** `docs(site): designing in the viewer`.

### Task 6: Whole-branch checks and pull request

- [ ] **Step 1:** From the repo root run the full checks: package builds, `pnpm -r test`, `format:check`, `lint`, `commands --check`, site `typecheck` and a production `next build`.
- [ ] **Step 2:** Final review of the whole branch against this plan and the spec.
- [ ] **Step 3:** Push `feat/designer-add` and open a PR against `release/2.5` (ask the user before pushing).
