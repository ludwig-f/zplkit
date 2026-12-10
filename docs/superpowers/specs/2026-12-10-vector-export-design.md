# SVG and PDF export

Issue #32. A small change.

## Why

The renderer draws outlines before turning them into dots, so the same drawing
can be written as vectors: sharp previews at any zoom and in docs, and a PDF to
print on an ordinary printer or send to someone without a label printer.

## Goals

- `renderSvg` and `renderPdf` in `@zplkit/render`, in Node and the browser.
- "Download SVG" and "Download PDF" in the viewer's Export menu.
- Everything the PNG shows also shows in the vector output: text, barcodes,
  shapes, `^GF` graphics, white drawing, reverse printing (`^FR`, `^LR`),
  mirrored and upside-down labels, and a print width narrower than the label.

## Not doing

- CLI and MCP formats. A follow-up.
- Several labels arranged on an A4 or sticker sheet.
- Selectable text. Text is written as outlines, so it looks the same everywhere.
- Matching the printer dot for dot. The PNG stays the reference for that.

## Constraints

- No new dependencies. `fflate`, already used, compresses the PDF.
- PNG output does not change by a single dot.

## Approaches

1. **Record the outlines, then write them out.** Picked. Smooth at any zoom,
   small files, and one shared step for both formats. Edges are slightly cleaner
   than a real print, and reverse printing needs care.
2. **Write each printed dot as a rectangle.** Exact and simple, but jagged when
   zoomed and much bigger.
3. **Put the PNG inside a PDF.** Almost no code, but not vector and no real SVG.

## Design

**Recording.** The text, barcode, symbol and shape code draws into a small
interface instead of straight into `Raster`: fill a path in black or white.
`Raster` keeps behaving as today. A recorder implements the same interface and
keeps a list per label of filled paths and reversed groups. `^GF` graphics are
recorded as rectangles, one per run of black dots. Mirroring, upside-down and
centering a narrow print width become one transform for the label.

**Reverse printing.** A reversed field is painted white with a "difference"
blend, which flips whatever is under it. The blend applies once to the whole
field, so parts of it that overlap don't flip back: an isolated group in SVG, a
transparency group in PDF.

**Library.** Both take the same options as `renderZpl` without `grayscale`.

- `renderSvg(zpl, options): Promise<string[]>`: one SVG per different label,
  sized in millimeters, with a white background.
- `renderPdf(zpl, options): Promise<Uint8Array>`: one document with a page per
  different label, at the label's real size. `^PQ` copies don't repeat pages.
  ZPL that prints no label is an error.

**Viewer.** The Export menu gets "Download SVG", one file per label shown, and
"Download PDF", one file with every label up to the same cap as the ZIP.

**Docs.** The render package README and the viewer guide.

## How we'll know it works

- Replaying a recording into a dot grid matches the PNG renderer exactly, over
  the existing test labels.
- SVG and PDF files, drawn by a browser or PDF viewer, are compared by eye and
  pixel against the PNG for reversed text, a reversed shape over a barcode, a
  `^GF` graphic, and a mirrored, upside-down, narrow label.

## Left to the builder

File layout inside the package, the exact shape of the recorded list, and how
curves and numbers are written out.
