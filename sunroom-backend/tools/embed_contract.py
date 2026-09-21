"""
Bake the blank Champion contract into the web bundle — twice, two ways.

    python tools/embed_contract.py "<Champion Paperwork.pdf>"

  contractPdf.ts    the whole document, base64. What gets marked and exported.
  contractPage.ts   PAGE 1 as a 1-bit PNG, base64. What the rep TAPS ON.

Both come out of ONE run over ONE file, and that is the point of putting them
in the same script. The review screen shows the page image and places every
tap target on it from contractMap's coordinates, so an image from a different
revision of the form than the coordinates is a screen where every box is
subtly in the wrong place — and it looks completely normal. Two generators
invite exactly that; one cannot produce it.

It ships as BASE64 IN A SOURCE FILE rather than as a bundler asset on purpose.
The whole appointment runs with no signal, and a contract the rep cannot produce
at the kitchen table is worth less than no contract at all — an asset is a URL
the app has to fetch, and a cold offline load is exactly when that fails. Base64
is inside the JS bundle itself, so if the app opened, the contract is there.

WHY THE IMAGE IS 1-BIT, which is the only interesting decision in here. The
form is a SCAN, so its grey speckle is what the compressor spends everything
on: at 2.5x the same page is 909KB as JPEG q82, 531KB as greyscale PNG and
104KB thresholded to black and white. The scan carries no tone worth keeping
— it is black print on white paper — so the 5x saving costs nothing anyone
can see. Measured, not assumed; re-measure before changing the format.

Regenerate whenever Champion reissues the form, and re-run
`tools/contract_boxes.py` at the same time: a new revision moves every
coordinate, and the marks would land on the old positions in silence.
"""
import base64
import hashlib
import io
import os
import sys

import pypdfium2 as pdfium

src = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser(
    "~/Downloads/Champion Paperwork.pdf"
)
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(
    os.path.dirname(__file__), "..", "..", "sunroom-app", "services", "contract",
    "contractPdf.ts",
)
raw = open(src, "rb").read()
b64 = base64.b64encode(raw).decode()
name = os.path.basename(src)
digest = hashlib.sha256(raw).hexdigest()[:16]

with open(out, "w", encoding="utf-8", newline="\n") as f:
    f.write(
        f"""// GENERATED — do not edit by hand.
//   python tools/embed_contract.py "<{name}>"
//
// The blank Champion contract, base64, {len(raw):,} bytes -> {len(b64):,} chars.
// sha256: {digest}
//
// In a SOURCE FILE rather than a bundler asset because the appointment runs with
// no signal: an asset is a URL the app has to fetch, and a cold offline load is
// exactly when that fails. If the app opened, the contract is here.
//
// It is a flat SCAN — no AcroForm fields, no text layer — so nothing here can be
// filled by name. Every mark is drawn at an absolute coordinate; see
// contractMap.ts, and re-run tools/contract_boxes.py if this file is ever
// regenerated from a new revision of the form.
export const CONTRACT_SHA = "{digest}";
export const CONTRACT_FILENAME = "{name}";
export const CONTRACT_PDF_BASE64 =
  "{b64}";
"""
    )
print(f"{out}: {len(raw):,} bytes -> {len(b64):,} chars  sha256:{digest}")

# ── EVERY PAGE AS AN IMAGE, for the review screen to draw and the rep to tap ─
# Rendered at 2.5x so the print stays crisp when the screen zooms in far
# enough to aim at a 5pt checkbox, then thresholded (see the note above).
#
# ALL FOUR, since 2026-09-20. It was page 1 alone while the map was page 1
# alone; there is work to do on the other three, and a page the screen cannot
# show is a page the rep has to fill by hand off a printout. Measured cost of
# the other three: +167KB of base64 (142KB -> 305KB), on the same "once per app
# update, not per appointment" reasoning that already bought Sentry's 1.2MB.
page_out = os.path.join(os.path.dirname(out), "contractPage.ts")
SCALE = 2.5
THRESHOLD = 185      # the same ink/paper split contract_boxes.py measured

doc = pdfium.PdfDocument(io.BytesIO(raw))
entries = []
report = []
for i in range(len(doc)):
    page = doc[i]
    pw, ph = page.get_size()
    grey = page.render(scale=SCALE).to_pil().convert("L")
    bw = grey.point(lambda p: 255 if p > THRESHOLD else 0, mode="1")
    buf = io.BytesIO()
    bw.save(buf, "PNG", optimize=True, bits=1)
    png = buf.getvalue()
    png64 = base64.b64encode(png).decode()
    entries.append(
        f'  {{ pt: {{ w: {pw:g}, h: {ph:g} }}, '
        f'px: {{ w: {bw.size[0]}, h: {bw.size[1]} }}, '
        f'png: "{png64}" }},'
    )
    report.append(f"  page {i}: {bw.size[0]}x{bw.size[1]}px, {len(png):,} bytes -> {len(png64):,} chars")

with open(page_out, "w", encoding="utf-8", newline="\n") as f:
    f.write(
        f"""// GENERATED — do not edit by hand.
//   python tools/embed_contract.py "<{name}>"
//
// ALL {len(doc)} PAGES of the blank Champion contract as 1-bit PNGs at {SCALE}x.
//
// THESE ARE THE PAGES THE REP TAPS ON. The review screen draws one at a time
// and lays every tap target over it from contractMap's coordinates, so the two
// have to be the same revision of the form — which is why this file and
// contractPdf.ts are written by ONE run of ONE generator, and why both carry
// the sha below. If they ever disagree, the image is from a different contract
// than the coordinates and every box is quietly in the wrong place.
//
// `pt` is the PDF page size the coordinates are in; `px` is the rendered image.
// They are not the same shape on every page — pages 1-2 are 1008pt tall and
// 3-4 are 792 — which is exactly why the size travels WITH the image.
//
// 1-bit because the form is a SCAN and its grey is speckle, not tone: page 1
// costs 909KB as JPEG q82, 531KB as greyscale PNG, and 104KB like this. See
// tools/embed_contract.py before changing the format.
export const CONTRACT_PAGE_SHA = "{digest}";

export const CONTRACT_PAGES = [
{chr(10).join(entries)}
] as const;
"""
    )
print(f"{page_out}:")
print(chr(10).join(report))
