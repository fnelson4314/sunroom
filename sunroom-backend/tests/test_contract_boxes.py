"""
The checkbox detector, pinned against the contract the app actually ships.

    ./venv/Scripts/python.exe tests/test_contract_boxes.py

It reads the SAME bytes as `services/contract/contractPdf.ts`, so the detector
and the embedded form can never be tuned against different revisions of the
paperwork.

WHY THESE NUMBERS ARE GROUND TRUTH, and not guesses:

  page 1  Contract Acknowledgment & Funding Authorization - ruled lines only,
          NO checkboxes anywhere. Every detection is a false positive.
  page 3  Notice of Cancellation - solid body text, NO checkboxes. Same.
  page 2  DOES have checkboxes (the Lead Safe addendum: "built prior to 1978",
          Option 1, Option 2). It is NOT a false-positive page - I assumed it
          was, looked, and was wrong.

The first detector scored 10 / 7 / 146 on those three pages: 146 letters on a
page with nothing to find, mostly O, D, C, G and the bowl of R. It also MISSED
real boxes. Both are fixed and both directions are pinned below, because a
retune that fixes one by breaking the other looks like progress.
"""
import base64
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

try:
    import numpy  # noqa: F401
    import pypdfium2 as pdfium
except ImportError as e:  # a dev tool's deps, not the service's
    print(f"SKIP: {e} (pip install pypdfium2 numpy)")
    sys.exit(0)

from tools.contract_boxes import find_boxes, SCALE

HERE = os.path.dirname(os.path.abspath(__file__))
EMBED = os.path.join(
    HERE, "..", "..", "sunroom-app", "services", "contract", "contractPdf.ts"
)

# Real boxes the FIRST detector threw away, in PDF points. Each one was traced
# to its cause before it was fixed, and they are two different causes:
#
#   Extrusion / Panel Location  one edge renders ANTI-ALIASED GREY, so at the
#                               old DARK=140 that edge read as blank paper
#   Footer / Landing / 1978     a 2px border on one side and 1px on the other,
#                               which puts the box's own frame inside the ring
#                               and scores it like a letter
RECOVERED = [
    (23.8, 767.2, "Footer YES"),
    (41.8, 767.2, "Footer NO"),
    (41.8, 759.2, "Pour new slab w/footers NO"),
    (296.2, 749.2, "Landing YES"),
    (296.2, 740.8, "Re-support existing deck YES"),
    (214.0, 641.5, "Panel Location B"),
    (229.0, 641.0, "Panel Location C"),
    (174.0, 633.0, "Extrusion"),
    (21.2, 525.2, "Gable/Studio tie-in YES"),
    (433.2, 418.2, "Was home built prior to 1978 YES"),
]


def load_pdf() -> bytes:
    src = open(EMBED, encoding="utf-8").read()
    m = re.search(r'CONTRACT_PDF_BASE64 =\s*\n?\s*"([^"]+)"', src)
    assert m, "contractPdf.ts no longer holds a base64 contract"
    return base64.b64decode(m.group(1))


def main() -> int:
    doc = pdfium.PdfDocument(load_pdf())
    # 5 since 2026-09-21: the CW18 worksheet is appended as the last page.
    # Only the first four are scored -- the worksheet is a dot grid with no
    # checkboxes, and it is not part of the ground truth below.
    assert len(doc) == 5, f"the contract should be 5 pages, got {len(doc)}"
    found = {}
    for p in range(4):
        img = doc[p].render(scale=SCALE).to_pil().convert("RGB")
        h_pt = doc[p].get_height()
        found[p] = [
            ((x + w / 2) / SCALE, h_pt - (y + h / 2) / SCALE)
            for (x, y, w, h) in find_boxes(img)
        ]
        print(f"page {p}: {len(found[p])} boxes")

    fails = []

    # ── The form must still be found ────────────────────────────────────────
    # 166 today. A floor, not a target: a retune that finds MORE real boxes is
    # welcome, one that quietly drops twenty is the regression this catches.
    if len(found[0]) < 160:
        fails.append(f"page 0 found only {len(found[0])} boxes, expected >= 160")
    if len(found[2]) < 5:
        fails.append(f"page 2 found only {len(found[2])} boxes, expected >= 5")

    # ── Letters must NOT be found ───────────────────────────────────────────
    # These two pages have no checkboxes at all, so anything here is a letter.
    # Was 10 and 146; is 0 and 2.
    if len(found[1]) > 2:
        fails.append(f"page 1 has NO checkboxes but found {len(found[1])}")
    if len(found[3]) > 6:
        fails.append(f"page 3 has NO checkboxes but found {len(found[3])}")

    # ── The specific boxes that used to be missed ───────────────────────────
    for x, y, label in RECOVERED:
        if not any(abs(bx - x) <= 2 and abs(by - y) <= 2 for bx, by in found[0]):
            fails.append(f"lost a box that was fixed once already: {label} ({x}, {y})")

    # ── Coordinates are PDF points, bottom-left origin ──────────────────────
    # The conversion that silently puts every mark upside down.
    for bx, by in found[0]:
        if not (0 < bx < 612 and 0 < by < 1008):
            fails.append(f"box at ({bx}, {by}) is off a 612x1008pt page")
            break
    top = [y for _, y in found[0] if y > 950]
    if top:
        fails.append(f"{len(top)} boxes above y=950pt — the origin looks flipped")

    for f in fails:
        print("FAIL " + f)
    print(
        "\ncontract boxes: the form is found, the letters are not, "
        "and the ten once-missed boxes are still there"
        if not fails
        else f"\n{len(fails)} failure(s)"
    )
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
