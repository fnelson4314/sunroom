"""Build the device sweep's stand-in for Apple's system font.

The app draws its text in the iPhone/iPad system font (SF), which is wider than
Barlow, the font the web build uses, so a browser sweep of the web build passes
text that is cut off on a phone ("Regenerate" beside a $13,223 total,
2026-12-14). There is no SF on Linux, so this takes Inter's letter shapes and
gives every character SF's own width (scripts/device-sweep-apple-widths.json,
measured on a Mac), with kerning and ligatures removed so a string is exactly
the sum of its characters. device-sweep.mjs SWEEP_FONT=app loads these files
and adds SF's per-size tracking as letter-spacing.

Run (from sunroom-app):  python3 scripts/build-sweep-font.py <out dir> [Inter dir]
Needs: pip install fonttools; Inter's static .otf files (Debian/Ubuntu
fonts-inter puts them in /usr/share/fonts/opentype/inter).
"""

import json
import os
import statistics
import sys

from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
WIDTHS = json.load(open(os.path.join(HERE, "device-sweep-apple-widths.json"), encoding="utf-8"))
# Whole strings measured this way ran as much as 1.1% narrower than AppKit
# (kerned pairs, Display shapes); this makes every one at least as wide.
SAFETY = 1.012
FILES = {"400": "Inter-Regular.otf", "500": "Inter-Medium.otf", "600": "Inter-SemiBold.otf",
         "700": "Inter-Bold.otf", "800": "Inter-ExtraBold.otf"}


def build(out_dir: str, inter_dir: str) -> None:
    os.makedirs(out_dir, exist_ok=True)
    chars = WIDTHS["chars"]
    for weight, name in FILES.items():
        font = TTFont(os.path.join(inter_dir, name))
        upm = font["head"].unitsPerEm
        cmap = font.getBestCmap()
        hmtx = font["hmtx"].metrics
        em = WIDTHS["weights"][weight]["em17"]
        ratios = []
        set_glyphs = set()
        for ch, e in zip(chars, em):
            g = cmap.get(ord(ch))
            if g is None:
                continue
            adv, lsb = hmtx[g]
            want = round(e * upm * SAFETY)
            if adv:
                ratios.append(want / adv)
            hmtx[g] = (want, lsb)
            set_glyphs.add(g)
        # Anything else (accents, symbols the table lacks) by the median ratio.
        r = statistics.median(ratios)
        for g, (adv, lsb) in list(hmtx.items()):
            if g not in set_glyphs and adv:
                hmtx[g] = (round(adv * r), lsb)
        for tag in ("GPOS", "GSUB", "kern"):
            if tag in font:
                del font[tag]
        font["hhea"].advanceWidthMax = max(a for a, _ in hmtx.values())
        path = os.path.join(out_dir, f"sweep-app-{weight}.otf")
        font.save(path)
        print(path, f"(others x{r:.3f})")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    build(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "/usr/share/fonts/opentype/inter")
