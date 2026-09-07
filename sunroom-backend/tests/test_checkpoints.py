"""Runnable check for session checkpoints. No network, no DB, no AI credits.

    python test_checkpoints.py

The bug this feature exists for: `generate_sunroom` overwrote `render_urls` and
`autoSaveDraft` overwrote `draft_state`, so regenerating after a tweak destroyed
both the render the customer liked AND the config (hence the price) behind it.
A mistake in here loses a render silently, which is exactly the failure the
feature is supposed to end — so the append, the pairing and the copy-back are
all pinned.
"""

import sys

# app/ lives one level up now that this file is in tests/ (or tools/).
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import checkpoints as cp


def row(draft="cfg-A", urls=("u1",), price=1000, existing=None, active=None):
    return {
        "draft_state": {"tag": draft},
        "render_urls": list(urls),
        "render_url": urls[0] if urls else None,
        "total_price": price,
        "checkpoints": existing,
        "active_checkpoint": active,
    }


# ── normalize: an un-migrated column reads as empty, never as a crash ─────────
assert cp.normalize(None) == []
assert cp.normalize("garbage") == []
assert cp.normalize([{"id": "a"}]) == [{"id": "a"}]

# ── urls_of tolerates the pre-render_urls single column ──────────────────────
assert cp.urls_of({"render_urls": ["a", "b"]}) == ["a", "b"]
assert cp.urls_of({"render_url": "only"}) == ["only"]
assert cp.urls_of({"render_urls": [], "render_url": "only"}) == ["only"]
assert cp.urls_of({}) == []
assert cp.urls_of({"render_urls": ["a", None, "b"]}) == ["a", "b"]

# ── make_entry pairs the row's CONFIG with the renders just produced ─────────
# The whole point of snapshotting at generation COMPLETION: these two halves
# must belong to each other. A checkpoint holding V2's config and V1's picture
# is worse than no checkpoint at all.
v1 = cp.make_entry(row(draft="cfg-A", urls=("u1", "u2"), price=48300), [])
assert v1["label"] == "V1"
assert v1["draft_state"] == {"tag": "cfg-A"}
assert v1["render_urls"] == ["u1", "u2"]
assert v1["render_url"] == "u1"
assert v1["total_price"] == 48300
assert v1["id"] and v1["created_at"]

# Labels count up, and the generate path's own URL list wins over the row's
# (the task holds what it just made before it has written it anywhere).
v2 = cp.make_entry(row(draft="cfg-B", urls=("stale",), price=51000), [v1],
                   render_urls=["fresh1", "fresh2"], render_key="k2")
assert v2["label"] == "V2"
assert v2["render_urls"] == ["fresh1", "fresh2"]
assert v2["render_key"] == "k2"
assert v2["id"] != v1["id"], "checkpoint ids must be unique"

# The label carries NO price or timestamp: a rename must not throw the price
# away, and a time formatted server-side would carry the server's timezone.
assert "$" not in v1["label"] and ":" not in v1["label"]

# ── activate_patch restores config, renders AND price together ───────────────
patch = cp.activate_patch(v1)
assert patch["draft_state"] == {"tag": "cfg-A"}, "switching must restore the config"
assert patch["render_urls"] == ["u1", "u2"]
assert patch["render_url"] == "u1"
assert patch["total_price"] == 48300, "the quote must follow the picture"
assert patch["active_checkpoint"] == v1["id"]

# Round trip: generate V2, switch back to V1, and V1 is byte-for-byte what it
# was — the failure the user reported ("we end up wanting to go back").
after_v2 = cp.activate_patch(v2)
assert after_v2["draft_state"] == {"tag": "cfg-B"}
back = cp.activate_patch(cp.find([v1, v2], v1["id"]))
assert back == patch

# ── find ─────────────────────────────────────────────────────────────────────
assert cp.find([v1, v2], v2["id"]) is v2
assert cp.find([v1, v2], "nope") is None
assert cp.find([], "nope") is None

# ── a refine lands on the ACTIVE checkpoint only ─────────────────────────────
# V2's wording edits must not follow the user back to V1.
entries = cp.with_appended_render([dict(v1), dict(v2)], v2["id"], "refined-1")
assert entries[0]["render_urls"] == ["u1", "u2"], "V1 must be untouched"
assert entries[1]["render_urls"] == ["fresh1", "fresh2", "refined-1"]

# Idempotent — a re-poll that reports the same URL twice must not duplicate it.
again = cp.with_appended_render(entries, v2["id"], "refined-1")
assert again[1]["render_urls"] == ["fresh1", "fresh2", "refined-1"]

# No active marker (a row that predates the column) falls back to the newest.
fallback = cp.with_appended_render([dict(v1), dict(v2)], None, "refined-2")
assert fallback[1]["render_urls"][-1] == "refined-2"
assert fallback[0]["render_urls"] == ["u1", "u2"]

# Nothing to attach to, or nothing to attach: no crash, no invention.
assert cp.with_appended_render([], "x", "u") == []
assert cp.with_appended_render(None, None, "u") == []
assert cp.with_appended_render([dict(v1)], v1["id"], "")[0]["render_urls"] == ["u1", "u2"]

# ── rename keeps everything else ─────────────────────────────────────────────
renamed = cp.sync_after_rename([dict(v1), dict(v2)], v1["id"], "With gable")
assert renamed[0]["label"] == "With gable"
assert renamed[0]["render_urls"] == ["u1", "u2"]
assert renamed[0]["total_price"] == 48300
assert renamed[1]["label"] == "V2"
assert cp.sync_after_rename([dict(v1)], "nope", "x")[0]["label"] == "V1"

# ── the size columns move with the switch ────────────────────────────────────
# They are live columns exactly like the price. Leaving them behind printed the
# PREVIOUS version's dimensions in the customer's own PROJECT SPECS, directly
# above line items priced from the RESTORED one: session cff95258 restored to a
# 120in side wall still read "Depth 11 ft" over "120in -> 10 x 8 ft".
two_wall = {"walls": [
    {"id": "A", "widthIn": "122", "heightIn": "96"},
    {"id": "B", "widthIn": "168", "heightIn": "96"},
]}
assert cp.dimensions_of(two_wall) == {"width_ft": 14.0, "depth_ft": 11.0, "height_ft": 8.0}

# Feet are CEILED, matching the configurator's inToCeilFt: 122in is 11ft, and
# the pricing and the printed dimension have to agree about that.
narrowed = {"walls": [dict(two_wall["walls"][0], widthIn="120"), two_wall["walls"][1]]}
assert cp.dimensions_of(narrowed)["depth_ft"] == 10.0

# A patio cover has no walls; its footprint is its own three fields.
assert cp.dimensions_of({
    "walls": [], "roofOnlyWidthIn": "120", "roofOnlyDepthIn": "144",
    "roofOnlyWallHeightIn": "84",
}) == {"width_ft": 10.0, "depth_ft": 12.0, "height_ft": 7.0}

# Undeducible dimensions are OMITTED, never written as null — a one-wall nook
# has no side wall, and blanking a size the row already holds is worse.
assert "depth_ft" not in cp.dimensions_of({"walls": [{"id": "B", "widthIn": "96", "heightIn": "96"}]})
assert cp.dimensions_of({}) == {}
assert cp.dimensions_of(None) == {}
assert cp.dimensions_of({"walls": "junk"}) == {}
assert cp.dimensions_of({"walls": [{"id": "B", "widthIn": "0"}]}) == {}

# A screen room keeps its own wall array — the activeWalls() rule. The two are
# kept in sync by the configurator, so this only stops that sync being
# load-bearing for a dimension the customer sees.
screen_state = {
    "selectedProductLine": {"wall_system": "2_inch"},
    "walls": [{"id": "B", "widthIn": "999", "heightIn": "999"}],
    "screenRoom": {"walls": [
        {"id": "A", "widthIn": "145", "heightIn": "84"},
        {"id": "B", "widthIn": "145", "heightIn": "84"},
    ]},
}
assert cp.dimensions_of(screen_state) == {"width_ft": 13.0, "depth_ft": 13.0, "height_ft": 7.0}
# A non-screen room still reads the sunroom array, untouched.
assert cp.dimensions_of({
    "selectedProductLine": {"wall_system": "4_inch"},
    "walls": [{"id": "B", "widthIn": "240", "heightIn": "96"}],
    "screenRoom": {"walls": [{"id": "B", "widthIn": "12", "heightIn": "12"}]},
})["width_ft"] == 20.0
# A screen room with no screen walls yet falls back rather than crashing.
assert cp.dimensions_of({"selectedProductLine": {"wall_system": "2_inch"}}) == {}

# ...and activate_patch carries them, so the switch is a FULL restore.
sized = cp.activate_patch({"id": "c9", "draft_state": narrowed, "render_urls": ["u"],
                           "total_price": 52032})
assert sized["depth_ft"] == 10.0 and sized["width_ft"] == 14.0
assert sized["total_price"] == 52032 and sized["active_checkpoint"] == "c9"
# A checkpoint with no config must not blank the row's dimensions.
assert "width_ft" not in cp.activate_patch({"id": "c0", "render_urls": ["u"]})

print("checkpoints: append pairs config with render, activate restores all four")
sys.exit(0)
