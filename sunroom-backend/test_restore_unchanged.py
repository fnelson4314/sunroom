"""Self-check for restore_unchanged() — the anti-ghosting step in refine_render.

A follow-up edit must land where it was asked for and NOWHERE else: everything
outside the changed region has to come back bit-identical from the previous
render, otherwise a chain of edits keeps re-softening the whole structure.

    python test_restore_unchanged.py      (no network, no credits)
"""
import io
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from app.replicate_service import restore_unchanged  # noqa: E402

rng = np.random.default_rng(0)


def png(a):
    b = io.BytesIO()
    Image.fromarray(a.astype(np.uint8)).save(b, "PNG")
    return b.getvalue()


# A "render": fine vertical frame lines on a mid field — the structure that keeps
# getting mushier in a real chain.
base = np.full((480, 640, 3), 120, float)
base[:, ::40] = 235
base += rng.normal(0, 2, base.shape)
prev = np.clip(base, 0, 255)

# The model's answer: the requested change (a repainted band) PLUS the whole-frame
# reconstruction drift that is the actual ghosting mechanism.
new = np.asarray(
    Image.fromarray(prev.astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8)), float
) + rng.normal(0, 3, prev.shape)
new[300:420, 80:560] = [200, 150, 90]
new = np.clip(new, 0, 255)

out = np.asarray(Image.open(io.BytesIO(restore_unchanged(png(new), png(prev)))).convert("RGB"), float)

edited = np.zeros(prev.shape[:2], bool)
edited[300:420, 80:560] = True
far = ~np.asarray(Image.fromarray((edited * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(9)), bool)

kept = np.abs(out - prev).mean(2)[far].mean()
took = np.abs(out - new).mean(2)[edited].mean()
print(f"untouched area drift vs previous render: {kept:.2f}  (want ~0)")
print(f"requested edit applied, error vs model:  {took:.2f}  (want ~0)")
assert kept < 1.0, f"ghosting would still accumulate: untouched area moved {kept:.2f}"
assert took < 2.0, f"the requested change did not survive: {took:.2f}"

# Guards: nothing changed, and everything changed, both pass straight through.
same = png(prev)
assert restore_unchanged(same, same) == same, "no-op edit must pass through"
whole = np.clip(prev + 90, 0, 255)
assert restore_unchanged(png(whole), same) == png(whole), "global edit must pass through"

print("ok — edits land where asked, everything else survives untouched")
