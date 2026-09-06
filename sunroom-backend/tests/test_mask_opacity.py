"""The re-lock mask may never blend a pixel the renderer drew.

`composite_bytes_masked` blends per pixel, so alpha 0.66 means 66% model output
and 34% original photograph. Any drawn pixel below 255 ships see-through.

The old `prepare_render_mask` blurred the shape in place, putting the feather's
ramp on BOTH sides of every edge. On a sunroom wall that is a rounding error. On
a patio cover it is the whole structure — measured on session 322b6521
(2026-09-06): a post is 36px wide and only 9-12px of it were fully opaque, alpha
running 0.66 / 0.79 / 0.88 / 0.94 / 0.98 / 1.00 / 0.98 / 0.87 / 0.66 across it.
48.4% of a cover's drawn structure was opaque against 92.9% for a sunroom, which
is exactly why roof-only renders came back transparent and sunrooms never did.
The best raw gpt-image-2 output of that day, 0.675 of the composite's own
contrast, shipped at 0.617. An opaque cover was not reachable at any prompt.

Same bug, smaller, was here before: grow/feather were 4/14 in the canny era and
were cut to 3/8 on 2026-07-13 over a "faded, semi-transparent overhang" at the
roof rake. Halving it moved the threshold instead of removing it. Hence a
GUARANTEE rather than a number: the ramp lives entirely outside the structure.

The thin bar is the whole point — a 36px post is the narrowest member the
renderer draws, and it is the one every tuning-based fix has failed.

    python tests/test_mask_opacity.py       # from sunroom-backend/
"""
import io
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.replicate_service import prepare_render_mask

H = W = 400


def png(a):
    buf = io.BytesIO()
    Image.fromarray(a).save(buf, format="PNG")
    return buf.getvalue()


m = np.zeros((H, W), np.uint8)
m[80:340, 40:76] = 255          # a POST: 36px wide, the narrowest drawn member
m[80:340, 150:360] = 255        # a WALL: 210px wide
shapes = {"post": (slice(80, 340), slice(40, 76)), "wall": (slice(80, 340), slice(150, 360))}

out, coverage = prepare_render_mask(png(m))
a = np.asarray(Image.open(io.BytesIO(out)).convert("L"), np.float32) / 255.0

for name, box in shapes.items():
    inside = a[box]
    print(f"{name:5} {inside.shape[1]:3}px wide — opaque {(inside > 0.999).mean() * 100:6.2f}%, "
          f"min alpha {inside.min():.3f}")
    assert inside.min() >= 0.999, (
        f"the {name} ships {(1 - inside.min()) * 100:.0f}% see-through at its worst pixel "
        f"(alpha {inside.min():.3f}) — the feather is eating into the drawn structure again. "
        f"Ramp OUTWARD only; the guarantee is that every drawn pixel is 255."
    )

# The soft join to the background has to survive — that is what the feather is
# for. Without it this test would pass on a plain binary mask.
row = a[200]
ramp = row[76:120]
assert 0.02 < ramp.max() < 0.999 or (ramp[0] > 0.5 and ramp[-1] < 0.02), (
    "no outward ramp beside the post — the mask went fully binary and the "
    f"structure now cuts hard into the photo: {np.round(ramp[::4], 2)}"
)
assert (ramp < 0.02).any(), f"the ramp never reaches the background: {np.round(ramp[::4], 2)}"

# tasks.py falls back to a bounding-box mask outside 1%-85%. A real cover
# measures 0.136 and a 3-wall sunroom 0.469, so there is room, but the outward
# dilation is what moves this number and it should not drift into the guard.
assert 0.01 < coverage < 0.85, coverage
print(f"coverage {coverage:.3f} (tasks.py falls back outside 0.01-0.85)")
print("MASK OPACITY OK — nothing the renderer drew can ship blended")
