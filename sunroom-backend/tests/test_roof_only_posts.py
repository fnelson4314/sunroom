"""A patio cover's posts: what the worker draws a DRAFT with.

    ./venv/Scripts/python.exe tests/test_roof_only_posts.py

_draft_post_count mirrors roofOnlyPostLayout (sunroom-app/hooks/
useConfigureState.ts), which every generate resolves on the device. The worker
only derives the counts itself when it rebuilds a cover from a saved draft (a
refine, and tools/comp_harness.py), so this is the one place the two can drift
without the app noticing. sunroom-app/tests/roof_only.test.mjs pins the same
numbers on the app side.

The rule (user, 2026-10-11): a studio stands on one row across the front; a
gable on an ODD row across the gable end (3 by default, the middle one under
the peak) plus posts down each side back to the house. The renderer reads a
gable's postCount as the positions down each side INCLUDING both corners, so
side + 1, and frontPosts as the row across the gable end.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.tasks import _draft_post_count, _parse_roof_only_opts  # noqa: E402


def gable(**kw):
    return {"roofOnlySubStyle": "gable", "roofOnlyWidthIn": "240", **kw}


def studio(**kw):
    return {"roofOnlySubStyle": "studio", "roofOnlyDepthIn": "144", **kw}


# Defaults: the same drawing the single count used to give (n a side + 3 across).
assert _draft_post_count(gable(roofOnlyDepthIn="144")) == {"postCount": 3, "frontPosts": 3}
assert _draft_post_count(gable(roofOnlyDepthIn="96")) == {"postCount": 2, "frontPosts": 3}
assert _draft_post_count(gable(roofOnlyDepthIn="300")) == {"postCount": 5, "frontPosts": 3}
assert _draft_post_count(studio(roofOnlyWidthIn="240")) == {"postCount": 4}
assert _draft_post_count(studio(roofOnlyWidthIn="96")) == {"postCount": 2}

# The rep's counts. A gable's front is odd and at least 3, whatever was typed.
for asked, front in [("5", 5), ("4", 5), ("2", 3), ("1", 3), ("", 3), ("x", 3)]:
    got = _draft_post_count(gable(roofOnlyDepthIn="144", roofOnlyFrontPosts=asked))
    assert got["frontPosts"] == front, (asked, got)
assert _draft_post_count(gable(roofOnlyDepthIn="144", roofOnlySidePosts="4")) == {
    "postCount": 5, "frontPosts": 3,
}
assert _draft_post_count(studio(roofOnlyWidthIn="240", roofOnlyFrontPosts="6")) == {"postCount": 6}

# A draft saved with the OLD single count keeps its posts: a gable's meant the
# positions down each side, corners included; a studio's, the front.
assert _draft_post_count(gable(roofOnlyDepthIn="144", roofOnlyPostCount="4")) == {
    "postCount": 4, "frontPosts": 3,
}
assert _draft_post_count(studio(roofOnlyWidthIn="240", roofOnlyPostCount="6")) == {"postCount": 6}
# ...but only when the new fields are absent: a blank new field means auto.
assert _draft_post_count(
    gable(roofOnlyDepthIn="144", roofOnlyPostCount="6", roofOnlySidePosts="")
) == {"postCount": 3, "frontPosts": 3}
print("roof only: the worker derives a draft's posts the way the app does")

# The options blob: frontPosts survives validation, odd and at least 3, and a
# blob without it draws the three a gable has always had.
assert _parse_roof_only_opts(json.dumps({"postCount": 3, "frontPosts": 5}))["frontPosts"] == 5
assert _parse_roof_only_opts(json.dumps({"postCount": 3, "frontPosts": 4}))["frontPosts"] == 5
assert _parse_roof_only_opts(json.dumps({"postCount": 3}))["frontPosts"] == 3
assert _parse_roof_only_opts("not json")["frontPosts"] == 3
print("roof only: frontPosts reaches the renderer odd and at least 3")
