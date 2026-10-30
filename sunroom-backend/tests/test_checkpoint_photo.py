"""QA 2026-10-29, finding 13: switching back to a saved version keeps the NEW
house photo.

    ./venv/Scripts/python.exe tests/test_checkpoint_photo.py   (from sunroom-backend/)

Failed before the fix. Report: docs/QA_ADVERSARIAL_2026-10-29.md.

A rep retakes the photo on a design that already has a row, re-plots and
regenerates (V2). Switching back to V1 restores V1's render, config, points and
price, but the row's house_photo_url stays the V2 photo: the quote's "before",
Present's before/after and the next generate all pair V1's points with a
photo they were never plotted on.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import checkpoints as cp

OLD = "https://x.supabase.co/storage/v1/object/public/renders/house-photos/old.jpg"
NEW = "https://x.supabase.co/storage/v1/object/public/renders/house-photos/new.jpg"

v1 = cp.make_entry(
    {
        "draft_state": {"walls": [], "_meta": {"photoUri": OLD, "wall_corners": "{\"_6pt\":[]}"}},
        "render_urls": ["r1"],
        "render_url": "r1",
        "total_price": 1000,
        "house_photo_url": OLD,
    },
    [],
)
patch = cp.activate_patch(v1)
got = patch.get("house_photo_url")
if got != OLD:
    print(f"FAIL activating V1 leaves house_photo_url alone (would stay {NEW!r}); patch has {got!r}")
    sys.exit(1)
print("ok   activating a version restores the photo it was rendered on")
