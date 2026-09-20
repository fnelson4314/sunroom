/**
 * Draw the marks onto the real contract and hand the rep a PDF.
 *
 * The original pages are kept BYTE FOR BYTE: pdf-lib loads the document and we
 * only draw on top, so what the customer signs is Champion's own form with ink
 * added, not a reproduction of it. That is the whole constraint (user,
 * 2026-09-17: "we can't create our own contract").
 *
 * It runs ON THE DEVICE, with no server. The appointment happens in a driveway
 * an hour past the last cell tower, and the contract is the one artifact that
 * absolutely cannot wait for signal — the same reason the quote prices itself
 * offline. Nothing here touches the network.
 */
// THE UMD BUNDLE, NOT THE PACKAGE ENTRY — and this is not a style choice.
//
// pdf-lib 1.17.1 declares `tslib: ^1.11.1`, npm hoists tslib 2.8.1, and Metro
// resolves pdf-lib's ESM build (`module: es/index.js`). That build does a
// DEFAULT import of tslib; tslib 2's CommonJS has no default export, so Metro's
// interop hands it `undefined` and the module throws on load:
//
//   TypeError: Cannot destructure property '__extends' of 'n.default'
//
// It builds clean and takes the QUOTE SCREEN white at runtime — the whole
// route, not just the button. Exactly the family CLAUDE.md already records for
// `@babel/runtime` in metro.config.js: an ESM/CJS interop mismatch that only
// appears when the page loads.
//
// `dist/pdf-lib.min.js` is the standalone UMD build with tslib INLINED and no
// external dependencies, so there is nothing left to mis-resolve. Fixing it
// here rather than in metro.config.js on purpose: that file is one line for a
// reason and every previous resolver edit made something else break later.
//
// Types still come from the package, so the API is checked as normal.
import type * as PdfLib from "pdf-lib";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PDFDocument, rgb } = require("pdf-lib/dist/pdf-lib.min.js") as typeof PdfLib;
import { CHECKBOXES, TEXT_FIELDS, type CheckboxId, type TextFieldId } from "./contractMap";
import { CONTRACT_PDF_BASE64 } from "./contractPdf";

/** Ink: a dark blue that reads as pen against the black form, so anyone looking
 *  at a signed copy can see at a glance what the app filled in. */
const INK = rgb(0.07, 0.15, 0.55);
/** Half-width of the X, in points. The boxes are ~5pt across; the mark is drawn
 *  slightly PROUD of them, the way a person crosses a box. */
const X_ARM = 3.1;
const X_WEIGHT = 1.1;

function bytesFromBase64(b64: string): Uint8Array {
  // atob on web and in Hermes; Buffer is not available in either.
  const bin =
    typeof atob === "function"
      ? atob(b64)
      : // eslint-disable-next-line @typescript-eslint/no-var-requires
        Buffer.from(b64, "base64").toString("binary");
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export type ContractMarks = {
  checks: CheckboxId[];
  text?: Partial<Record<TextFieldId, string>>;
};

/**
 * The filled contract as PDF bytes.
 *
 * An unknown id THROWS rather than being skipped. A silently dropped mark is a
 * box the rep believes is crossed and is not, and they will not re-read a row
 * the app claims to have done — the same reasoning behind the `skipped` list
 * that fillContract returns.
 */
export async function buildContractPdf(marks: ContractMarks): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytesFromBase64(CONTRACT_PDF_BASE64));
  const pages = doc.getPages();

  for (const id of marks.checks) {
    const at = CHECKBOXES[id];
    if (!at) throw new Error(`contract: no coordinate for checkbox "${id}"`);
    const page = pages[at.page];
    if (!page) throw new Error(`contract: page ${at.page} does not exist`);
    // Two strokes through the box centre. Lines rather than a glyph so the mark
    // does not depend on a font being embedded, and stays crisp at any zoom.
    const opts = { thickness: X_WEIGHT, color: INK };
    page.drawLine({
      start: { x: at.x - X_ARM, y: at.y - X_ARM },
      end: { x: at.x + X_ARM, y: at.y + X_ARM },
      ...opts,
    });
    page.drawLine({
      start: { x: at.x - X_ARM, y: at.y + X_ARM },
      end: { x: at.x + X_ARM, y: at.y - X_ARM },
      ...opts,
    });
  }

  for (const [id, value] of Object.entries(marks.text ?? {})) {
    if (!value) continue;
    const at = (TEXT_FIELDS as Record<string, { page: number; x: number; y: number; size?: number }>)[id];
    if (!at) throw new Error(`contract: no coordinate for text field "${id}"`);
    const page = pages[at.page];
    if (!page) throw new Error(`contract: page ${at.page} does not exist`);
    // No custom font: the standard Helvetica is already in every PDF reader, so
    // nothing has to be embedded and the file stays the size of the original.
    page.drawText(String(value), { x: at.x, y: at.y, size: at.size ?? 9, color: INK });
  }

  return doc.save();
}
