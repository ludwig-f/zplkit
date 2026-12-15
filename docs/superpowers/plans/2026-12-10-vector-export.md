# SVG and PDF Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `renderSvg` and `renderPdf` in `@zplkit/render`, with "Download SVG" and "Download PDF" in the viewer.

**Architecture:** The text, barcode, symbol and shape code draws through a `Fill` function instead of straight into a `Raster`. A recorder passes in its own `Fill` and keeps what was drawn, element by element. Two small writers turn that recording into SVG and PDF.

**Tech Stack:** TypeScript (ESM, NodeNext), Vitest, fflate; Next.js and React for the viewer.

**Spec:** `docs/superpowers/specs/2026-12-10-vector-export-design.md`

## Global Constraints

- No new dependencies. `fflate` compresses the PDF.
- PNG output does not change by a single dot.
- `renderSvg` and `renderPdf` take the options of `renderZpl` without `grayscale`, and work in Node and the browser.
- Text is outlines. No fonts are embedded.
- `^PQ` copies don't repeat SVG files or PDF pages.
- Not in scope: CLI and MCP formats, several labels per sheet.
- Commits: `HUSKY=0 git commit -S`, ending `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Never skip signing.

## Review Focus

- `^LR` or `^FR` over blank label: the field prints black; over black it prints white (Tasks 3 and 4).
- A reversed field whose parts overlap each other: flipped once as a whole, never twice (Task 2 replay, Tasks 3 and 4 one group per field).
- ZPL that prints no label: `renderSvg` gives `[]`, `renderPdf` throws a clear `RangeError` (Tasks 3 and 4).
- Label sizes that aren't a whole number of dots (101.6 × 152.4 mm at 8 dpmm): the SVG and PDF page are exactly that size (Tasks 3 and 4).
- A field hanging off the edge or past a narrow `^PW`: clipped to the print area, as in the PNG (Tasks 3 and 4).

---

### Task 1: Draw through a `Fill` function

A refactor: no behavior changes.

**Files:**
- Modify: `packages/render/src/raster.ts`, `text.ts`, `barcode.ts`, `symbols.ts`, `render.ts`

**Interfaces:**
- Produces, in `raster.ts`:
  - `type Fill = (path: Path, color: Color, options?: { dropouts?: boolean }) => void`
  - `const fillInto = (raster: Raster): Fill`
- Produces: `drawText(fill: Fill, text, options, color)`, `drawGlyphs(fill: Fill, glyphs, place, color)`, `drawBarcode(fill: Fill, element, dpmm, color)`, `drawPlaceholder(fill: Fill, placeholder, dpmm, color)`, `drawSymbol(fill: Fill, symbol, color)`
- Produces, in `render.ts`:
  - `const trace = (fill: Fill, element: Exclude<Element, { kind: "bitmap" }>, dpmm: number, color: Color): void` — the current `switch` without the bitmap case
  - `draw(raster, element, dpmm, color = "B")` keeps its signature (`design.ts` uses it): stamps a bitmap, otherwise calls `trace(fillInto(raster), …)`
  - `justified(element, size: Pick<Raster, "width" | "height" | "sampling">, dpmm)`
  - `const prepare = (zpl: string | readonly Command[], options: RenderOptions): { width: number; height: number; labels: LabelLayout[] }` — the size and label-count checks and the `layout()` call now at the top of `renderLabels`

- [ ] **Step 1: Record today's output**

Write a script in the scratchpad that imports `packages/render/build/index.js`, renders every sample in `apps/site/playground/designer/corpus.ts` with `renderLabels`, with `antialias` both false and true, and prints one SHA-1 of each raster's `ink` bytes.

Run: `pnpm -s --filter "./packages/*" build`, then the script into `before.txt`.
Expected: one line per label per antialias setting, no errors.

- [ ] **Step 2: Make the changes in Interfaces**

`fillRect` in `barcode.ts` takes a `Fill` too. The bitmap case keeps its `raster.touch` and direct ink writes.

- [ ] **Step 3: Verify nothing moved**

Run: `pnpm -s --filter "./packages/*" build && pnpm --filter @zplkit/render test`, then the script into `after.txt` and `diff before.txt after.txt`.
Expected: all tests pass; `diff` prints nothing.

- [ ] **Step 4: Commit** — `refactor(render): draw through a fill function`

---

### Task 2: Record a label as vectors

**Files:**
- Create: `packages/render/src/record.ts`
- Test: `packages/render/src/record.test.ts`

**Interfaces:**
- Consumes: `Fill`, `trace`, `justified`, `prepare` from Task 1.
- Produces:

```ts
type Paint = { path: Path; color: Color; dropouts: boolean };
/** What one element drew. A reversed mark flips what's under its ink. */
type Mark = { reverse: boolean; paints: Paint[] };
type VectorLabel = {
  widthMm: number; heightMm: number; dpmm: number;
  /** Whole dots, as in the PNG */
  width: number; height: number;
  /** The print area marks are drawn in, and how far from the left it sits */
  printWidth: number; offset: number;
  mirrored: boolean; inverted: boolean;
  marks: Mark[];
};
const recordLabels = (zpl: string, options: Omit<RenderOptions, "antialias">): VectorLabel[];
const bitmapPath = (element: Extract<Element, { kind: "bitmap" }>): Path;
```

`bitmapPath` is one rectangle per run of set bits in a row, magnified. Consecutive paints of one color that are each a single contour forming an axis-aligned rectangle (barcode modules and bars) are merged into one `Paint`, every contour wound clockwise, so viewers don't show hairlines between touching modules. Paths with several contours are never merged or rewound: their directions cut holes. A reversed element is recorded with color `"B"`, as the PNG's mask is.

- [ ] **Step 1: Write the failing tests**

`replay(label: VectorLabel): Raster` lives in the test file: `fillPath` each paint into a `printWidth × height` center-sampled raster; for a reversed mark, paint into an empty mask and flip the ink where the mask is set; then mirror, invert and center as `renderLabels` does.

```ts
const size = { widthMm: 50, heightMm: 30, dpmm: 8 };
const samples = {
  text: "^XA^FO20,20^A0N,40,40^FDHello gjpq^FS^FO20,80^ADN,36,20^FDBitmap^FS^FO380,20^A0R,30,30^FDTurned^FS^XZ",
  justified: "^XA^FO380,20,1^A0N,30,30^FDRight^FS^FO380,80,1^GB80,40,4^FS^XZ",
  shapes: "^XA^FO10,10^GB200,100,6,B,4^FS^FO230,10^GC90,5^FS^FO10,130^GE150,80,4^FS^FO200,130^GD90,80,6,B,R^FS^FO30,30^GB60,60,60,W^FS^XZ",
  barcodes: "^XA^FO20,20^BY2^BCN,60,Y,N,N^FD123456^FS^FO20,120^BQN,2,4^FDMA,zplkit^FS^FO200,120^BXN,5,200^FDmatrix^FS^XZ",
  graphic: "^XA^FO20,20^GFA,8,8,2,F0F00F0FAAAA5555^FS^FO60,20^XGR:NONE.GRF,3,3^FS^XZ",
  reversed: "^XA^FO0,0^GB300,100,100^FS^FO20,20^FR^A0N,60,60^FDReverse^FS^FO20,130^FR^A0N,60,60^FDBlank^FS^FO20,60^FR^BY2^BCN,60,Y,N,N^FD42^FS^XZ",
  labelReverse: "^XA^LRY^FO0,0^GB300,100,100^FS^FO20,20^A0N,60,60^FDLR^FS^XZ",
  turned: "^XA^PW300^PMY^POI^FO10,10^A0N,40,40^FDMirror^FS^FO250,100^GB100,40,40^FS^XZ",
  unsupported: "^XA^FO20,20^B4N,20^FDnope^FS^XZ",
};

test.each(Object.entries(samples))("replaying %s gives the PNG's dots", (_, zpl) => {
  const expected = renderLabels(zpl, size);
  const recorded = recordLabels(zpl, size).map(replay);
  expect(recorded).toHaveLength(expected.length);
  recorded.forEach((raster, i) => expect(raster.ink).toStrictEqual(expected[i].ink));
});

test("records a reversed field as one mark", () => {
  const [label] = recordLabels(samples.reversed, size);
  expect(label.marks.filter((m) => m.reverse)).toHaveLength(3);
});

test("merges the modules of a matrix code into one path", () => {
  const [label] = recordLabels("^XA^FO20,20^BQN,2,4^FDMA,zplkit^FS^XZ", size);
  expect(label.marks[0].paints).toHaveLength(1);
});

test("gives no labels for ZPL that prints none", () => {
  expect(recordLabels("^FO10,10", size)).toStrictEqual([]);
});
```

- [ ] **Step 2: Run to see them fail**

Run: `pnpm --filter @zplkit/render exec vitest --run record`
Expected: FAIL, `./record.js` doesn't exist.

- [ ] **Step 3: Implement `record.ts`**

- [ ] **Step 4: Run to see them pass**

Run: `pnpm --filter @zplkit/render exec vitest --run record`
Expected: PASS.

- [ ] **Step 5: Commit** — `feat(render): record labels as vector paths`

---

### Task 3: `renderSvg`

**Files:**
- Create: `packages/render/src/svg.ts`
- Modify: `packages/render/src/index.ts`
- Test: `packages/render/src/svg.test.ts`

**Interfaces:**
- Consumes: `recordLabels`, `VectorLabel`.
- Produces: `toSvg(label: VectorLabel): string`; exported from the package: `type VectorOptions = Omit<RenderOptions, "antialias">`, `renderSvg(zpl: string, options: VectorOptions): Promise<string[]>`

Document shape (numbers rounded to 3 decimals):

```xml
<svg xmlns="http://www.w3.org/2000/svg" width="{widthMm}mm" height="{heightMm}mm" viewBox="0 0 {widthMm*dpmm} {heightMm*dpmm}">
<rect width="100%" height="100%" fill="#fff"/>
<svg x="{offset}" width="{printWidth}" height="{height}" style="isolation:isolate">
<rect width="100%" height="100%" fill="#fff"/>
<g transform="…only when mirrored or inverted">
<path d="M0 0L…Z" fill="#000"/>
<g style="mix-blend-mode:difference;isolation:isolate"><path d="…" fill="#fff"/></g>
</g></svg></svg>
```

In a reversed group, `"B"` paints are `#fff` and `"W"` paints are `#000` (black leaves what's under unchanged). The inner `<svg>` clips to the print area without needing ids, which would collide with several labels on one page. Transforms: mirrored is `x → printWidth − x`; inverted is a half turn of the print area, applied after mirroring.

- [ ] **Step 1: Write the failing tests**

```ts
const size = { widthMm: 101.6, heightMm: 152.4, dpmm: 8 };

test("sizes the SVG in millimeters", async () => {
  const [svg] = await renderSvg("^XA^XZ", size);
  expect(svg).toContain('width="101.6mm" height="152.4mm" viewBox="0 0 812.8 1219.2"');
});

test("gives one SVG per different label", async () => {
  expect(await renderSvg("^XA^FDa^FS^PQ5^XZ^XA^XZ", size)).toHaveLength(2);
  expect(await renderSvg("", size)).toStrictEqual([]);
});

test("draws black and white paths", async () => {
  const [svg] = await renderSvg("^XA^FO0,0^GB10,10,10^FS^FO2,2^GB4,4,4,W^FS^XZ", size);
  expect(svg).toContain('<path d="M0 0L10 0L10 10L0 10Z" fill="#000"/>');
  expect(svg).toContain('fill="#fff"/>');
});

test("flips each reversed field as one group", async () => {
  const [svg] = await renderSvg("^XA^LRY^FO0,0^FDab^FS^FO0,50^FDcd^FS^XZ", size);
  expect(svg.match(/mix-blend-mode:difference/g)).toHaveLength(2);
});

test("clips to a narrow print width, centered", async () => {
  const [svg] = await renderSvg("^XA^PW400^FO390,0^GB50,10,10^FS^XZ", size);
  expect(svg).toContain('<svg x="206" width="400" height="1220"');
});

test("mirrors and turns the print area", async () => {
  const [svg] = await renderSvg("^XA^PW400^PMY^FO0,0^GB10,10,10^FS^XZ", size);
  expect(svg).toContain('transform="matrix(-1 0 0 1 400 0)"');
});
```

- [ ] **Step 2: Run to see them fail**

Run: `pnpm --filter @zplkit/render exec vitest --run svg`
Expected: FAIL, `renderSvg` is not exported.

- [ ] **Step 3: Implement `toSvg` and `renderSvg`**, with a TSDoc comment on `renderSvg` saying the PNG is the reference for what prints.

- [ ] **Step 4: Run to see them pass**

Run: `pnpm --filter @zplkit/render exec vitest --run svg`
Expected: PASS.

- [ ] **Step 5: Commit** — `feat(render): render labels as SVG`

---

### Task 4: `renderPdf`

**Files:**
- Create: `packages/render/src/pdf.ts`
- Modify: `packages/render/src/index.ts`
- Test: `packages/render/src/pdf.test.ts`

**Interfaces:**
- Consumes: `recordLabels`, `VectorLabel`, `VectorOptions`.
- Produces: `toPdf(labels: VectorLabel[]): Uint8Array`; exported: `renderPdf(zpl: string, options: VectorOptions): Promise<Uint8Array>`

Structure of the file (PDF 1.4):
- Catalog, page tree, one shared `<< /Type /ExtGState /BM /Difference >>`, then per label a page, its content stream and one form XObject per reversed mark; `xref` table with byte offsets and trailer.
- Page: `/MediaBox [0 0 w h]` with `w = widthMm × 72 / 25.4`; `/Group << /S /Transparency /CS /DeviceGray >>`.
- Content: `s 0 0 -s 0 h cm` (`s = 72 / 25.4 / dpmm`, so drawing is in dots from the top left); clip to `offset 0 printWidth height`; fill it white; translate by `offset`; apply mirrored/inverted `cm`; then the marks. Paint: `0 g` or `1 g`, `x y m`, `x y l`, `h` per contour, `f` per paint (nonzero, like the raster).
- Reversed mark: a form with `/BBox [0 0 printWidth height]` and `/Group << /S /Transparency /I true /CS /DeviceGray >>`, `"B"` painted `1 g`, `"W"` painted `0 g`; used with `q /Diff gs /Fn Do Q`.
- Streams are `zlibSync` from fflate with `/Filter /FlateDecode`.
- No labels: `throw new RangeError("The ZPL prints no labels, so there's nothing to put in a PDF.")`

- [ ] **Step 1: Write the failing tests**

The test file decodes the bytes as latin1 and inflates streams with `unzlibSync`.

```ts
const size = { widthMm: 101.6, heightMm: 152.4, dpmm: 8 };

test("has a page per different label, at the label's size", async () => {
  const pdf = text(await renderPdf("^XA^FDa^FS^PQ5^XZ^XA^XZ", size));
  expect(pdf.startsWith("%PDF-1.4")).toBe(true);
  expect(pdf).toContain("/Count 2");
  expect(pdf).toContain("/MediaBox [0 0 288 432]");
});

test("points every xref entry at its object", async () => {
  const pdf = text(await renderPdf("^XA^FO0,0^FR^GB10,10,10^FS^XZ", size));
  const xref = Number(/startxref\n(\d+)/.exec(pdf)![1]);
  expect(pdf.slice(xref, xref + 4)).toBe("xref");
  const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n/gm)];
  offsets.forEach(([, offset], i) =>
    expect(pdf.slice(Number(offset)).startsWith(`${i + 1} 0 obj`)).toBe(true)
  );
});

test("draws paths in dots", async () => {
  const bytes = await renderPdf("^XA^FO0,0^GB10,10,10^FS^XZ", size);
  expect(streams(bytes)[0]).toContain("0 g\n0 0 m\n10 0 l\n10 10 l\n0 10 l\nh\nf");
});

test("flips each reversed field as one transparency group", async () => {
  const pdf = text(await renderPdf("^XA^LRY^FO0,0^FDab^FS^FO0,50^FDcd^FS^XZ", size));
  expect(pdf).toContain("/BM /Difference");
  expect(pdf.match(/\/Subtype \/Form/g)).toHaveLength(2);
});

test("clips to a narrow print width", async () => {
  const bytes = await renderPdf("^XA^PW400^FO390,0^GB50,10,10^FS^XZ", size);
  expect(streams(bytes)[0]).toContain("206 0 400 1220 re\nW n");
});

test("says so when there's no label to print", async () => {
  await expect(renderPdf("", size)).rejects.toThrow("prints no labels");
});
```

- [ ] **Step 2: Run to see them fail**

Run: `pnpm --filter @zplkit/render exec vitest --run pdf`
Expected: FAIL, `renderPdf` is not exported.

- [ ] **Step 3: Implement `toPdf` and `renderPdf`**

- [ ] **Step 4: Run to see them pass**

Run: `pnpm --filter @zplkit/render exec vitest --run pdf`
Expected: PASS.

- [ ] **Step 5: Look at real output**

From a scratchpad script, write the `reversed`, `labelReverse`, `turned`, `graphic` and `barcodes` samples from Task 2 as PNG, SVG and PDF. Open each SVG in Chrome at the PNG's pixel size, screenshot it and compare with the PNG. Convert each PDF with `qlmanage -t -s 1600 -o <dir> file.pdf` and read the image next to the PNG.
Expected: same content in the same places; reversed fields look the same; no hairlines inside the QR code. SVG pixels differ from the PNG only along edges.

- [ ] **Step 6: Commit** — `feat(render): render labels as PDF`

---

### Task 5: Viewer buttons and docs

**Files:**
- Modify: `apps/site/playground/Viewer.tsx`, `packages/render/README.md`, `apps/site/content/docs/(guides)/viewer.mdx`
- Create: `apps/site/playground/vector-export.ts`
- Test: `apps/site/playground/vector-export.test.ts`

**Interfaces:**
- Consumes: `renderSvg`, `renderPdf`, `VectorOptions`.
- Produces:
  - `svgFiles(zpl: string, options: VectorOptions, name: string): Promise<{ filename: string; blob: Blob }[]>`
  - `pdfFile(zpl: string, options: VectorOptions, name: string): Promise<{ filename: string; blob: Blob }>`

- [ ] **Step 1: Write the failing tests**

```ts
const options = { widthMm: 50, heightMm: 30, dpmm: 8 };

test("names one SVG after the label", async () => {
  const [file] = await svgFiles("^XA^XZ", options, "box");
  expect(file.filename).toBe("box.svg");
  expect(file.blob.type).toBe("image/svg+xml");
});

test("numbers several SVGs", async () => {
  const files = await svgFiles("^XA^XZ^XA^XZ", options, "box");
  expect(files.map((f) => f.filename)).toStrictEqual(["box-1.svg", "box-2.svg"]);
});

test("puts every label in one PDF", async () => {
  const file = await pdfFile("^XA^XZ^XA^XZ", options, "box");
  expect(file.filename).toBe("box.pdf");
  expect(file.blob.type).toBe("application/pdf");
});
```

- [ ] **Step 2: Run to see them fail**

Run: `pnpm -s --filter "./packages/*" build && (cd apps/site && pnpm exec vitest --run vector-export)`
Expected: FAIL, `./vector-export` doesn't exist.

- [ ] **Step 3: Implement the helpers and the menu row**

The helpers import `@zplkit/render` dynamically. In the Export menu, after the PNG row: title "SVG and PDF", detail "Sharp at any size, for ordinary printers", buttons "Download SVG" and "Download PDF", disabled when `!images.length`. SVG renders with `limit: images.length`, PDF with `limit: ZIP_LABELS`; fonts as `downloadAll` passes them. A failure shows the same kind of notice as `downloadAll`.

- [ ] **Step 4: Run to see them pass**

Run: `(cd apps/site && pnpm exec vitest --run vector-export && pnpm -s typecheck)`
Expected: PASS, no type errors.

- [ ] **Step 5: Docs**

README: a short section under Usage showing `renderSvg` and `renderPdf`, saying the PNG is dot-exact and these are for viewing and ordinary printers. Viewer guide: one paragraph on the Export menu's new buttons.

- [ ] **Step 6: Try it in the browser**

Run the site, open the viewer, use both buttons on a label with a barcode and reverse text, and open the downloads.
Expected: files download with the right names and match the preview; no console errors.

- [ ] **Step 7: Run everything**

Run: `pnpm -s -r --filter "./packages/*" build && pnpm -r test && pnpm -s format:check && pnpm -s lint && pnpm -s commands --check && (cd apps/site && pnpm -s typecheck)`
Expected: all pass.

- [ ] **Step 8: Commit** — `feat(site): download labels as SVG and PDF`
