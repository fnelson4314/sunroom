"""Self-check for restore_unchanged() — the anti-ghosting step in refine_render.

A follow-up edit must land where it was asked for and NOWHERE else: everything
outside the changed region has to come back bit-identical from the previous
render, otherwise a chain of edits keeps re-softening the whole structure.

THE LOAD-BEARING ONE IS "no blended pixels". Every output pixel must come wholly
from the new render or wholly from the previous one. The version of this function
before 2026-08-23 feathered its mask, which left 6.6-14.3% of every real frame at
partial alpha (measured over 12 refine steps across 4 sessions) — and a pixel that
is the average of two independent generations is exactly what a doubled, hazy,
see-through structure is made of. The code meant to stop ghosting was causing it.

    python test_restore_unchanged.py      (no network, no credits)
"""
import io
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

# app/ lives one level up now that this file is in tests/ (or tools/).
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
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

# THE INVARIANT: no pixel may be a mix of the two renders. Checked against the
# real inputs above, not a toy pair.
both = np.stack([np.abs(out - new).max(2) <= 1, np.abs(out - prev).max(2) <= 1])
blended = ~both.any(0)
print(f"pixels blended between the two renders:  {blended.mean() * 100:.4f}%  (want 0)")
assert not blended.any(), (
    f"{blended.mean():.2%} of the frame is an average of two generations — "
    "that is the ghost; the mask must stay strictly binary"
)

# A re-framed answer cannot be registered, so it must pass through untouched
# rather than being diffed against a stretched previous render.
tall = np.clip(np.asarray(Image.fromarray(prev.astype(np.uint8)).resize((640, 360)), float), 0, 255)
assert restore_unchanged(png(tall), png(prev)) == png(tall), "a re-frame must pass through"

# A global pixel shift means the previous render no longer registers.
shifted = np.roll(new, 9, axis=1)
assert restore_unchanged(png(shifted), png(prev)) == png(shifted), "an offset frame must pass through"

# Guards: nothing changed, and everything changed, both pass straight through.
same = png(prev)
assert restore_unchanged(same, same) == same, "no-op edit must pass through"
whole = np.clip(prev + 90, 0, 255)
assert restore_unchanged(png(whole), same) == png(whole), "global edit must pass through"

# A SCATTERED change (user, 2026-11-05, cb14c8bc): the model redrew the house
# a little off, so the diff is strips along every siding course. Splicing those
# strips in is the blotchy patchwork; the model's own picture must ship instead.
siding = prev.copy()
siding[:, :, :] = 200
for r in np.cumsum(rng.integers(34, 46, 14)):
    siding[r:r + 10] = 150  # lap course shadows, irregular like a real wall
redraw = siding.copy()
redraw[:, 320:] = 200  # the house half redrawn: same siding, courses landed elsewhere
for r in np.cumsum(rng.integers(34, 46, 14)) + 17:
    redraw[r:r + 10, 320:] = 150
redraw = np.clip(redraw, 0, 255)
assert restore_unchanged(png(redraw), png(siding)) == png(redraw), "a scattered redraw must pass through"
# ...while one solid edit beside unchanged texture is still restored around.
local = siding.copy()
local[300:420, 80:560] = [200, 150, 90]
assert restore_unchanged(png(local), png(siding)) != png(local), "a solid local edit is still spliced"

print("ok — edits land where asked, everything else survives untouched")
