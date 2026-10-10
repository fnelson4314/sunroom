"""
Find every checkbox on the Champion contract and report it in PDF POINTS.

    python tools/contract_boxes.py "<path to Champion Paperwork.pdf>" <out dir>

The contract is a flat SCAN: no AcroForm fields, no text layer (verified - 0
fields, 0 extractable characters on all four pages). Nothing can be "filled" by
name, so every mark is drawn at an absolute coordinate, and the only question
that matters is where those coordinates are.

Reading them off a screenshot by eye is the trap CLAUDE.md already records twice
("eyeballing a JPEG and guessing crop coordinates both failed repeatedly").
So they are MEASURED: this finds the little hollow squares directly and prints
their centres, plus a numbered overlay so a human can say which is which.

HOW IT TELLS A CHECKBOX FROM THE LETTER O - the whole difficulty of this file.
The first version scored 10 / 7 / 146 detections on pages 1-3, and pages 1 and 3
have NO checkboxes at all, so 146 of those were letters: O, D, C, G and the bowl
of R. It also threw away real boxes. Four things fixed it, each measured against
those two pages as a false-positive set rather than guessed:

  DARK = 190      ink, not black. A real box can render one edge ANTI-ALIASED
                  GREY, in the 140-190 band, and at DARK=140 that edge read as
                  blank paper and the box was discarded.
  edge MEAN       with a floor on the worst edge, because a scanned box really
                  does have one weak side. Demanding all four be strong is what
                  dropped them.
  RING            the band just inside the border. A box border is thin, so the
                  ring behind it is blank; a letter's stroke is still there.
                  The single best feature of seven tried.
  ALIGNMENT       a form lines its checkboxes up in columns; body text does not.
                  It is what lets a box with a 2px border - which scores like a
                  letter on the ring - be rescued without bringing 25-85 letters
                  back with it.

`tests/test_contract_boxes.py` pins all of it against the contract the app
embeds, including the ten specific boxes this used to miss. Retune nothing here
without running it: every one of these four was measured, and a change that
fixes recall by wrecking precision looks like progress until you read the page.

Output (default: tools/contract_output/):
  contract-boxes-p<N>.png   the page with every box numbered
  contract-boxes.json       {page, n, x, y, side} per box, in PDF points

PDF points, not pixels, and the ORIGIN IS BOTTOM-LEFT - that is the one
conversion that silently puts every mark upside down if it is missed.

NOTE: the NUMBERS are positional, so they change whenever the detector does.
Coordinates are what contractMap.ts stores; a number written on a sticky note
is only good until the next run.
"""
import json
import os
import sys

import pypdfium2 as pdfium
from PIL import Image, ImageDraw

SCALE = 2                  # render scale; px -> pt is a divide by this
SIDES = range(9, 24)       # a checkbox at 2x is ~10-20px

# INK, not black. The misses were never a density problem: one edge of a real
# box renders ANTI-ALIASED GREY, in the 140-190 band, so at the old DARK=140
# that edge read as empty paper and the box was thrown away. Measured on two of
# them, pixels straight off the render ('+' = 140..190, '#' = black):
#
#   PanelLoc C top edge   ....+++++##+.+....
#   Extrusion left edge   ...++........##...
#
# Everything else about them was already perfect - the other three edges at 1.00.
DARK = 190

# A real box tolerates ONE weak edge, so the test is the MEAN with a floor on
# the worst. The old rule wanted all four above 0.72, which is what dropped them.
EDGE_MEAN_MIN = 0.82
EDGE_MIN = 0.30
# Longest UNBROKEN run along the worst edge. A box border is a straight line; a
# letter's bounding-box edge is a curve that only touches it in places.
EDGE_RUN_MIN = 0.55
CORE_MAX = 0.06            # the middle must be empty: an unticked box

# THE RING JUST INSIDE THE BORDER - the feature that separates a checkbox from a
# letter. A box border is thin, so the ring behind it is blank; O, D, C, G and R
# have a thick stroke that is still there. Measured over page 0 against page 3
# (the Notice of Cancellation, which has NO checkboxes, so every detection there
# is a false positive):
#
#            page 0 (mostly real)   page 3 (all letters)
#   ring     p50 0.15               p50 0.25
#
# Best of seven features tried, by a distance. `cornersWithInk` was measured and
# is WORTHLESS - both populations score 4/4 - so do not reach for it again.
RING_MAX = 0.26
# Ring value a candidate may reach and still be RESCUED by alignment (below).
RING_LOOSE = 0.55

# Some real boxes are printed with a 2px border on one side and 1px on the
# other, which puts their own frame inside the ring and scores them like a
# letter (measured 0.29-0.43 on seven of them). Tuning the ring to admit those
# costs 25-85 letters back, so the rescue is STRUCTURAL instead: a form's
# checkboxes line up in columns and rows, and body text does not.
ALIGN_TOL = 2              # px, how exactly a column must line up
ALIGN_MIN_COL = 3          # confirmed boxes needed before it counts as a column


def find_boxes(img):
    """Every hollow axis-aligned square of checkbox size.

    Four cheap rectangle tests over an integral image, then the one expensive
    test (unbroken run) on what survives, then an alignment rescue. Ordered that
    way deliberately: the run test is a Python loop, and running it on every
    candidate turned a parameter sweep from seconds into minutes.
    """
    import numpy as np

    g = np.asarray(img.convert("L"))
    b = (g < DARK).astype(np.int64)
    h, w = b.shape
    ii = np.zeros((h + 1, w + 1), np.int64)
    ii[1:, 1:] = b.cumsum(0).cumsum(1)

    def rect(y0, x0, y1, x1):
        """Dark count over [y0,y1) x [x0,x1), for whole arrays of corners."""
        return ii[y1, x1] - ii[y0, x1] - ii[y1, x0] + ii[y0, x0]

    def run_frac(v):
        """Longest unbroken dark run, as a fraction of the edge."""
        best = cur = 0
        for t in v:
            cur = cur + 1 if t else 0
            if cur > best:
                best = cur
        return best / len(v)

    hits = []
    for s in SIDES:
        ys, xs = np.mgrid[0 : h - s, 0 : w - s]
        top = rect(ys, xs, ys + 1, xs + s)
        bot = rect(ys + s - 1, xs, ys + s, xs + s)
        left = rect(ys, xs, ys + s, xs + 1)
        right = rect(ys, xs + s - 1, ys + s, xs + s)
        weakest = np.minimum(np.minimum(top, bot), np.minimum(left, right)) / s
        mean = (top + bot + left + right) / (4.0 * s)

        k = max(3, s // 5)
        core = rect(ys + k, xs + k, ys + s - k, xs + s - k) / max(1, (s - 2 * k) ** 2)

        j = min(3, (s - 2) // 2)
        ring_n = (s - 2) ** 2 - (s - 2 * j) ** 2
        ring = (
            rect(ys + 1, xs + 1, ys + s - 1, xs + s - 1)
            - rect(ys + j, xs + j, ys + s - j, xs + s - j)
        ) / max(1, ring_n)

        ok = (
            (weakest >= EDGE_MIN)
            & (mean >= EDGE_MEAN_MIN)
            & (core <= CORE_MAX)
            & (ring <= RING_LOOSE)
        )
        for y, x in zip(*np.nonzero(ok)):
            y, x = int(y), int(x)
            worst_run = min(
                run_frac(b[y, x : x + s]),
                run_frac(b[y + s - 1, x : x + s]),
                run_frac(b[y : y + s, x]),
                run_frac(b[y : y + s, x + s - 1]),
            )
            if worst_run < EDGE_RUN_MIN:
                continue
            hits.append(
                (float(mean[y, x]) + worst_run, x, y, s, float(ring[y, x]))
            )

    # Non-max suppression: one detection per box. CONFIDENT candidates sort
    # first, so a weak one can never suppress a box that passed the ring gate
    # outright and then fail the rescue itself - that alone cost ten real boxes.
    hits.sort(key=lambda t: (t[4] > RING_MAX, -t[0]))
    kept = []
    for score, x, y, s, r in hits:
        if any(
            abs(x + s / 2 - (kx + ks / 2)) < max(s, ks) * 0.7
            and abs(y + s / 2 - (ky + ks / 2)) < max(s, ks) * 0.7
            for _, kx, ky, ks, _ in kept
        ):
            continue
        kept.append((score, x, y, s, r))

    sure = [k for k in kept if k[4] <= RING_MAX]
    weak = [k for k in kept if k[4] > RING_MAX]

    # Columns of CONFIRMED boxes. A form lines its checkboxes up; body text does
    # not, which is what lets a weak box be told from a letter that scores like
    # one.
    centres = sorted(x + s / 2 for _, x, y, s, _ in sure)
    cols = []
    for c in centres:
        near = [v for v in centres if abs(v - c) <= ALIGN_TOL]
        if len(near) >= ALIGN_MIN_COL:
            mid = sum(near) / len(near)
            if not any(abs(mid - o) <= ALIGN_TOL for o in cols):
                cols.append(mid)

    in_col = lambda mx: any(abs(mx - c) <= ALIGN_TOL for c in cols)
    out = list(sure)
    for score, x, y, s, r in weak:
        mx, my = x + s / 2, y + s / 2
        # In a column itself, or sharing a row with a same-sized box that IS in
        # one. The row test alone lets any two letters on a text line rescue
        # each other - measured, it put 21 letters back on page 3.
        rowmate = any(
            abs((ky + ks / 2) - my) <= 3
            and abs(ks - s) <= 2
            and abs((kx + ks / 2) - mx) > s
            and in_col(kx + ks / 2)
            for _, kx, ky, ks, _ in sure
        )
        if in_col(mx) or rowmate:
            out.append((score, x, y, s, r))

    boxes = [(x, y, s, s) for _, x, y, s, _ in out]
    # Reading order: top to bottom in line-height bands, then left to right.
    boxes.sort(key=lambda bx: (round(bx[1] / 14), bx[0]))
    return boxes


# ─── RULED LINES, for the values that are WRITTEN rather than crossed ───────
#
# A checkbox has a detector; the line you write a name or a dimension on did
# not, so TEXT_FIELDS coordinates had to be read off the numbered PNG by eye.
# That is the one method CLAUDE.md records failing repeatedly ("eyeballing a
# JPEG and guessing crop coordinates both failed"), and it fails the standard
# contractMap.ts sets for itself: nothing in there is guessed.
#
# A rule is trivially separable from body text: an unbroken horizontal run of
# ink, far longer than any glyph, only a pixel or two thick. Both thresholds
# are in PIXELS at SCALE, and both are deliberately loose — a false positive
# here is a line nobody uses, while a miss is a coordinate somebody measures by
# hand.
RULE_MIN_LEN = 40          # px at 2x = 20pt. The shortest real rule is ~28pt.
RULE_MAX_THICK = 5         # px. Anything fatter is a table border or a bar.
RULE_GAP = 2               # px of white a scan may break a rule with


def find_rules(img):
    """Every horizontal ruled line, as (x0, x1, y) in PIXELS.

    Returns the line's own row, not a baseline: the caller lifts the text a
    couple of points above it, which is where handwriting sits on a form.
    """
    import numpy as np

    g = np.asarray(img.convert("L"))
    b = (g < DARK)
    h, w = b.shape
    runs = []
    for y in range(h):
        row = b[y]
        if not row.any():
            continue
        xs = np.flatnonzero(row)
        # Split the row's ink into runs, allowing RULE_GAP px of scanner white.
        brk = np.flatnonzero(np.diff(xs) > RULE_GAP + 1)
        for seg in np.split(xs, brk + 1):
            if len(seg) >= RULE_MIN_LEN:
                runs.append((int(seg[0]), int(seg[-1]), y))
    # A printed rule is 1-3px tall, so the same line appears on consecutive
    # rows. Keep ONE per line: the rows are merged and the line is reported at
    # its topmost row, which is the edge text sits above.
    runs.sort(key=lambda r: (r[2], r[0]))
    merged = []
    for x0, x1, y in runs:
        hit = None
        for m in merged:
            if abs(m[2] - y) <= RULE_MAX_THICK and not (x1 < m[0] - 8 or x0 > m[1] + 8):
                hit = m
                break
        if hit:
            hit[0] = min(hit[0], x0)
            hit[1] = max(hit[1], x1)
            hit[3] += 1
        else:
            merged.append([x0, x1, y, 1])
    # Drop anything thick enough to be a box border or a black bar.
    return [(m[0], m[1], m[2]) for m in merged if m[3] <= RULE_MAX_THICK]


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser(
        "~/Downloads/Champion Paperwork.pdf"
    )
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "contract_output"
    )
    os.makedirs(out, exist_ok=True)
    doc = pdfium.PdfDocument(src)
    every = []
    every_rule = []
    for i in range(len(doc)):
        page = doc[i]
        page_h_pt = page.get_height()
        img = page.render(scale=SCALE).to_pil().convert("RGB")
        boxes = find_boxes(img)
        d = ImageDraw.Draw(img)
        for n, (x, y, bw, bh) in enumerate(boxes):
            d.rectangle([x - 2, y - 2, x + bw + 1, y + bh + 1], outline=(255, 0, 255), width=2)
            d.text((x + bw + 4, y - 2), str(n), fill=(255, 0, 255))
            every.append(
                {
                    "page": i,
                    "n": n,
                    # Centre, in PDF points, y measured from the BOTTOM.
                    "x": round((x + bw / 2) / SCALE, 1),
                    "y": round(page_h_pt - (y + bh / 2) / SCALE, 1),
                    "side": round(bw / SCALE, 1),
                }
            )
        # The ruled LINES, numbered in their own series (L0, L1, ...) and drawn
        # in cyan so they cannot be confused with a box number on the overlay.
        rules = find_rules(img)
        rules.sort(key=lambda r: (round(r[2] / 14), r[0]))
        for n, (x0, x1, y) in enumerate(rules):
            d.line([x0, y, x1, y], fill=(0, 190, 255), width=3)
            d.text((x0 + 2, y - 13), f"L{n}", fill=(0, 140, 210))
            every_rule.append(
                {
                    "page": i,
                    "n": n,
                    # In PDF points. `x` is the line's LEFT end, which is where
                    # a value starts; `y` is the rule itself, so a caller adds
                    # a couple of points to sit the text on top of it.
                    "x0": round(x0 / SCALE, 1),
                    "x1": round(x1 / SCALE, 1),
                    "y": round(page_h_pt - y / SCALE, 1),
                    "len": round((x1 - x0) / SCALE, 1),
                }
            )
        img.save(os.path.join(out, f"contract-boxes-p{i}.png"))
        print(f"page {i}: {len(boxes)} checkboxes, {len(rules)} ruled lines  "
              f"({img.size[0]}x{img.size[1]}px, "
              f"{page.get_width():.0f}x{page_h_pt:.0f}pt)")
    with open(os.path.join(out, "contract-boxes.json"), "w") as f:
        json.dump(every, f, indent=1)
    with open(os.path.join(out, "contract-rules.json"), "w") as f:
        json.dump(every_rule, f, indent=1)
    print(f"total {len(every)} boxes -> contract-boxes.json")
    print(f"total {len(every_rule)} rules -> contract-rules.json")


if __name__ == "__main__":
    main()
