// WEB half of the thank-you letter's platform work (native: thankYouIO.ts).

// Fetch any image the page can show and redraw it as a JPEG cropped (cover) to
// `ratio`, so the two pictures are the same size side by side.
export async function jpegAt(url: string, ratio: number, maxW = 1600): Promise<Uint8Array> {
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

export async function ratioOf(url: string): Promise<number> {
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  return bmp.width / bmp.height;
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
