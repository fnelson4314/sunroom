"""match_siding puts the model's siding back on the rep's tap, and touches
nothing else. Free, no network.

    ./venv/Scripts/python.exe tests/test_match_siding.py
"""
import io
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.replicate_service import match_siding  # noqa: E402

W, H = 200, 120
img = np.full((H, W, 3), (90, 140, 60), np.uint8)          # grass
img[40:100, 40:160] = (161, 149, 133)                      # model's beige siding
img[40:100:10, 40:160] = (120, 110, 98)                    # course shadows
img[40:100, 95:105] = (245, 245, 245)                      # a white post in the band
img[100:110, 40:160] = (161, 149, 133)                     # drawn 10px past the mask
mask = np.zeros((H, W), np.uint8)
mask[40:100, 40:160] = 255
mask[40:100, 95:105] = 0                                   # the post is not siding


def enc(a, fmt):
    b = io.BytesIO()
    Image.fromarray(a).save(b, format=fmt, quality=100) if fmt == "JPEG" else Image.fromarray(a).save(b, format=fmt)
    return b.getvalue()


out = np.asarray(Image.open(io.BytesIO(match_siding(enc(img, "PNG"), enc(mask, "PNG"), "#A2A29C"))), float)

lap = out[45:58, 50:90].reshape(-1, 3)
med = np.median(lap, 0)
assert np.abs(med - (162, 162, 156)).max() <= 4, f"siding not on the tap: {med}"
assert out[47, 60, 0] > out[50, 60, 0] + 10, "course shadows flattened"
assert np.abs(out[70, 100] - 245).max() <= 3, f"white post recoloured: {out[70, 100]}"
assert np.abs(out[10, 10] - (90, 140, 60)).max() <= 3, "grass recoloured"
assert np.abs(out[107, 80] - med).max() <= 8, f"siding drawn past the mask left beige: {out[107, 80]}"

# No mask pixels (no colour matched): bytes come back untouched.
src = enc(img, "PNG")
assert match_siding(src, enc(np.zeros((H, W), np.uint8), "PNG"), "#A2A29C") == src

# siding_contrast (3294cc1e): siding the colour of the glass is darkened in
# the MODEL's composite, or a door (glass to the floor) reads as a window over
# a kneewall. Measured colours from that job's composite.
from app.replicate_service import siding_contrast  # noqa: E402

comp = np.full((H, W, 3), (232, 232, 227), np.uint8)       # white frames
comp[10:70, 40:160] = (141, 162, 165)                      # glass
comp[75:110, 40:160] = (143, 156, 165)                     # matched siding
gmask = np.zeros((H, W), np.uint8); gmask[10:70, 40:160] = 255
smask = np.zeros((H, W), np.uint8); smask[75:110, 40:160] = 255
c_out, changed = siding_contrast(enc(comp, "PNG"), enc(smask, "PNG"), enc(gmask, "PNG"))
c_out = np.asarray(Image.open(io.BytesIO(c_out)), float)
assert changed, "glass-coloured siding was not darkened"
assert c_out[92, 100].mean() < 141 - 40, f"siding still reads as glass: {c_out[92, 100]}"
assert np.abs(c_out[40, 100] - (141, 162, 165)).max() <= 3, "glass recoloured"
assert np.abs(c_out[5, 100] - (232, 232, 227)).max() <= 3, "frame recoloured"
# White (default) siding is far from the glass: untouched.
comp[75:110, 40:160] = (231, 230, 225)
src = enc(comp, "PNG")
assert siding_contrast(src, enc(smask, "PNG"), enc(gmask, "PNG")) == (src, False)
print("PASS test_match_siding")
