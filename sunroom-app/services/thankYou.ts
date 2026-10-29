/**
 * The THANK-YOU LETTER (user, 2026-10-22): one landscape page the rep leaves
 * with a customer once the job is sold, for the fridge. Before and after side
 * by side, a short note, and the rep's name, phone and email. It replaced the
 * customer share link, which is gone.
 *
 * WEB ONLY: images go through a canvas (any format the browser can show comes
 * out as JPEG, cropped to one shared box), and the hand-off is the browser's
 * share sheet.
 */
import type * as PdfLib from "pdf-lib";
import { IS_DEMO, Brand } from "@/constants/Brand";

// The standalone UMD build, for the tslib interop reason in exportContract.ts.
const { PDFDocument, StandardFonts, rgb } =
  require("pdf-lib/dist/pdf-lib.min.js") as typeof PdfLib;

export type ThankYouInput = {
  beforeUrl: string;
  afterUrl: string;
  // The SIGNED-IN rep: the letter goes out from their email, so "call me" is them.
  name: string;
  phone: string;
  email: string;
};

export function thankYouMessage(): string {
  const co = IS_DEMO ? "us" : "Champion";
  return (
    `Thank you for trusting ${co} to build your sunroom, we know it will be your ` +
    "favorite room in the house! Communication is important to our relationship, " +
    "so please feel free to call me anytime throughout your project if you have any questions."
  );
}

// Fetch any image the page can show and redraw it as a JPEG cropped (cover) to
// `ratio`, so the two pictures are the same size side by side.
async function jpegAt(url: string, ratio: number, maxW = 1600): Promise<Uint8Array> {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob);
  const w = Math.min(maxW, bmp.width);
  const h = Math.round(w / ratio);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const srcRatio = bmp.width / bmp.height;
  let sw = bmp.width, sh = bmp.height, sx = 0, sy = 0;
  if (srcRatio > ratio) { sw = bmp.height * ratio; sx = (bmp.width - sw) / 2; }
  else { sh = bmp.width / ratio; sy = (bmp.height - sh) / 2; }
  c.getContext("2d")!.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
  const out: Blob = await new Promise((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new Error("canvas"))), "image/jpeg", 0.88),
  );
  return new Uint8Array(await out.arrayBuffer());
}

async function ratioOf(url: string): Promise<number> {
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  return bmp.width / bmp.height;
}

// Greedy word wrap at `size` within `maxW` points.
function wrap(text: string, font: PdfLib.PDFFont, size: number, maxW: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > maxW && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function hex(c: string) {
  const n = parseInt(c.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

export async function buildThankYouPdf(input: ThankYouInput): Promise<Uint8Array> {
  const W = 792, H = 612, M = 40, GAP = 18; // US Letter, landscape
  const doc = await PDFDocument.create();
  doc.setTitle("Thank you");
  const page = doc.addPage([W, H]);
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const serifIt = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const sansB = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.12, 0.14, 0.18);
  const soft = rgb(0.38, 0.4, 0.45);
  const brand = hex(Brand.primary);

  // A brand band across the top, thin, so the pictures carry the page.
  page.drawRectangle({ x: 0, y: H - 10, width: W, height: 10, color: brand });
  page.drawRectangle({ x: 0, y: 0, width: W, height: 10, color: brand });

  // Pictures: one box shape for both, the AFTER's own ratio (the render comes
  // back at the photo's ratio, so the before crops by almost nothing).
  const ratio = await ratioOf(input.afterUrl).catch(() => 4 / 3);
  const boxW = (W - 2 * M - GAP) / 2;
  const boxH = Math.min(boxW / ratio, 300);
  const fitW = Math.min(boxW, boxH * ratio);
  // Centre the whole block (pictures, note, sign-off) between the two bands.
  const msgLines = wrap(thankYouMessage(), serif, 15, 560);
  const blockH = boxH + 62 + msgLines.length * 21 + 14 + 24 + (input.name ? 18 : 0) + 12;
  const top = H / 2 + blockH / 2;
  const imgs = await Promise.all([
    jpegAt(input.beforeUrl, ratio).catch(() => null),
    jpegAt(input.afterUrl, ratio).catch(() => null),
  ]);
  for (let i = 0; i < 2; i++) {
    const x = M + i * (boxW + GAP) + (boxW - fitW) / 2;
    const y = top - boxH;
    // A white mat and a hairline, like a print.
    page.drawRectangle({ x: x - 4, y: y - 4, width: fitW + 8, height: boxH + 8, color: rgb(1, 1, 1),
      borderColor: rgb(0.86, 0.87, 0.89), borderWidth: 0.75 });
    const bytes = imgs[i];
    if (bytes) page.drawImage(await doc.embedJpg(bytes), { x, y, width: fitW, height: boxH });
    const label = i ? "AFTER" : "BEFORE";
    page.drawText(label, { x: x + (fitW - sansB.widthOfTextAtSize(label, 10)) / 2, y: y - 22,
      size: 10, font: sansB, color: i ? brand : soft });
  }

  // The note, centred under the pictures in a readable measure.
  let y = top - boxH - 62;
  for (const line of msgLines) {
    page.drawText(line, { x: (W - serif.widthOfTextAtSize(line, 15)) / 2, y, size: 15, font: serif, color: ink });
    y -= 21;
  }

  // Sign-off: "Sincerely," then the rep, stacked and centred.
  y -= 14;
  const centre = (t: string, f: PdfLib.PDFFont, s: number, c = ink) => {
    page.drawText(t, { x: (W - f.widthOfTextAtSize(t, s)) / 2, y, size: s, font: f, color: c });
  };
  centre("Sincerely,", serifIt, 14, soft);
  y -= 24;
  if (input.name) { centre(input.name, sansB, 14); y -= 18; }
  const contact = [input.phone, input.email].filter(Boolean).join("   |   ");
  if (contact) centre(contact, sans, 11.5, soft);

  return doc.save();
}

/** "Maria Lopez" -> "Thank you - Maria Lopez.pdf" */
export function thankYouFilename(customer: string): string {
  const who = customer.replace(/[\\/:*?"<>|]+/g, "").trim();
  return who ? `Thank you - ${who}.pdf` : "Thank you.pdf";
}

/**
 * Hand the letter to the rep's mail app through the device's SHARE SHEET,
 * INSIDE the tap (Safari drops navigator.share once the click's activation
 * has expired, which is why the PDF is built before this is called). Tried on
 * every device, including Windows, whose Share panel can hand it to Mail or
 * Outlook, without asking canShare first: a desktop Chrome can answer false
 * there and share anyway. A share sheet cannot fill in the To line, so the
 * customer's email goes on the clipboard to paste.
 *
 * No share sheet, or it fails: the PDF DOWNLOADS and the caller says so. No
 * mailto: (user, 2026-10-22): on a laptop it opened a new Chrome tab (Gmail)
 * with nothing attached, since a mailto: link cannot carry a file.
 */
export async function emailThankYou(
  bytes: Uint8Array,
  filename: string,
  customerEmail: string,
): Promise<"shared" | "cancelled" | "downloaded"> {
  const file = new File([bytes as BlobPart], filename, { type: "application/pdf" });
  const subject = "Thank you from your sunroom team";
  const body = "Thank you again! Your before and after is attached.";
  if (customerEmail) navigator.clipboard?.writeText(customerEmail).catch(() => {});
  if (navigator.share) {
    try {
      await navigator.share({ files: [file], title: subject, text: body });
      return "shared";
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return "cancelled";
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "downloaded";
}
