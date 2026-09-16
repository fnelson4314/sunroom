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

# A 3-wall room's two side walls may be DIFFERENT lengths (user, 2026-09-15).
# The renderer draws one rectangle at the DEEPER of them, so the depth COLUMN
# follows the same rule rather than whichever side wall comes first in the
# array — the picture and the customer's PROJECT SPECS would otherwise disagree
# by the difference. sizeFields() in generate.tsx is the other writer and
# carries the identical rule; change one and change the other.
for a_in, c_in in (("132", "144"), ("144", "132")):
    uneven = {"walls": [
        {"id": "A", "widthIn": a_in, "heightIn": "96"},
        {"id": "B", "widthIn": "168", "heightIn": "96"},
        {"id": "C", "widthIn": c_in, "heightIn": "96"},
    ]}
    assert cp.dimensions_of(uneven)["depth_ft"] == 12.0, (a_in, c_in)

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

# ── a failed or cancelled generation must not leave a phantom price ─────────
# generate.tsx writes total_price and width/depth/height_ft onto the row BEFORE
# the pipeline runs (_append_checkpoint reads the price off the row). If nothing
# is drawn, those columns describe a design that does not exist. Real row
# 6641ee9a: $81,169 and 23ft on the home card, session detail and the CUSTOMER'S
# share page, over a render that is the $64,865, 21ft design.
prior = {
    "checkpoints": [{
        "id": "k1", "label": "V1", "total_price": 64865, "render_urls": ["r"],
        "draft_state": {"walls": [
            {"id": "B", "widthIn": "250", "heightIn": "96"},
            {"id": "A", "widthIn": "120"}]},
    }],
    "active_checkpoint": "k1",
}
back = cp.rollback_live_price(prior)
assert back["total_price"] == 64865
assert back["width_ft"] == 21.0 and back["depth_ft"] == 10.0 and back["height_ft"] == 8.0
# It restores the MONEY and the MEASUREMENTS only. draft_state is the rep's
# edited configuration and the thing they are about to retry -- putting the old
# one back is the write that destroyed two sessions before checkpoints existed.
assert "draft_state" not in back and "render_urls" not in back and "render_url" not in back
assert "active_checkpoint" not in back
# A first generation that fails has no earlier design to describe, so its
# columns are the intent and are left exactly as they are.
assert cp.rollback_live_price({"checkpoints": [], "active_checkpoint": None}) == {}
assert cp.rollback_live_price({"checkpoints": [{"id": "k1"}], "active_checkpoint": "gone"}) == {}
assert cp.rollback_live_price({}) == {}
# A dimension the old config cannot supply is OMITTED, never nulled -- blanking
# a size the row already holds would be worse than leaving it.
assert cp.rollback_live_price({
    "checkpoints": [{"id": "k", "total_price": 10, "draft_state": {}}],
    "active_checkpoint": "k",
}) == {"total_price": 10}

# ── the CHOSEN render survives ───────────────────────────────────────────────
# A version holds several renders: the variations of one generation, plus every
# touch-up made from it. Which one is current is a CHOICE, and it used to be
# thrown away by a bare urls[0]. Real row 2e71aae7: a touch-up at 03:43 was the
# row's live render while its version still pointed at the 00:31 original, so
# re-activating that version sent the home card, the PDF and the customer's page
# back three hours.
picked = {"id": "p1", "render_urls": ["first", "touched"], "render_url": "touched"}
assert cp.chosen_render(picked) == "touched"
assert cp.activate_patch(picked)["render_url"] == "touched"
# Falls back to the first when the stored one names nothing in the list.
assert cp.chosen_render({"render_urls": ["a", "b"], "render_url": "gone"}) == "a"
assert cp.chosen_render({"render_urls": ["a", "b"]}) == "a"
# A legacy entry with no list keeps whatever single render it has.
assert cp.chosen_render({"render_url": "solo"}) == "solo"
assert cp.chosen_render({}) is None

# A touch-up becomes that version's current render, not just another entry in
# its list -- the row's own column has always moved, the version's did not.
appended = cp.with_appended_render(
    [{"id": "a1", "render_urls": ["first"], "render_url": "first"}], "a1", "touched",
)
assert appended[0]["render_urls"] == ["first", "touched"]
assert appended[0]["render_url"] == "touched"
assert cp.activate_patch(appended[0])["render_url"] == "touched"

# ── picking a render in the gallery ──────────────────────────────────────────
# It has to reach the ACTIVE version too, or switching away and back discards it.
gallery = {
    "render_urls": ["v1", "v2", "v3"],
    "active_checkpoint": "c1",
    "checkpoints": [{"id": "c1", "render_urls": ["v1", "v2", "v3"], "render_url": "v1"}],
}
patch = cp.select_render_patch(gallery, "v3")
assert patch["render_url"] == "v3"
assert patch["checkpoints"][0]["render_url"] == "v3"
assert cp.activate_patch(patch["checkpoints"][0])["render_url"] == "v3"

# A render belonging to a version that is NOT active moves the row only: the
# row mirrors the active version, and writing the pick onto a different one
# would rewrite history the rep is not looking at.
other = {
    "render_urls": ["v1", "v2"],
    "active_checkpoint": "c2",
    "checkpoints": [
        {"id": "c1", "render_urls": ["v1"], "render_url": "v1"},
        {"id": "c2", "render_urls": ["v2"], "render_url": "v2"},
    ],
}
assert set(cp.select_render_patch(other, "v1")) == {"render_url"}

# A url that is not one of this session's renders is REFUSED. The column feeds
# a public page, so a row pointing at another session's picture is worse than
# an unchanged one.
assert cp.select_render_patch(gallery, "someone-elses") is None
# A legacy row with no render list still accepts its single render.
assert cp.select_render_patch({"render_url": "old"}, "old") == {"render_url": "old"}

# ── delete: bookkeeping only, but the row must never outlive its checkpoint ──
three = [
    {"id": "c1", "label": "V1", "draft_state": {"tag": "A"}, "render_urls": ["u1"], "total_price": 100},
    {"id": "c2", "label": "V2", "draft_state": {"tag": "B"}, "render_urls": ["u2"], "total_price": 200},
    {"id": "c3", "label": "V3", "draft_state": {"tag": "C"}, "render_urls": ["u3"], "total_price": 300},
]

# Deleting an INACTIVE version touches nothing but the list. The live columns
# still describe the active design, so re-pointing them would be a silent
# price/render change nobody asked for.
patch = cp.delete_patch(three, "c1", "c3")
assert [c["id"] for c in patch["checkpoints"]] == ["c2", "c3"]
assert set(patch) == {"checkpoints"}, patch

# Deleting the ACTIVE one MUST move every live column onto the survivor, or the
# row keeps describing a design that no longer has a checkpoint -- render, price
# and config all disagreeing with the version the strip says is current.
patch = cp.delete_patch(three, "c3", "c3")
assert [c["id"] for c in patch["checkpoints"]] == ["c1", "c2"]
assert patch["active_checkpoint"] == "c2"
assert patch["render_url"] == "u2" and patch["render_urls"] == ["u2"]
assert patch["total_price"] == 200 and patch["draft_state"] == {"tag": "B"}

# The newest survivor takes over even when the deleted one was in the middle.
assert cp.delete_patch(three, "c2", "c2")["active_checkpoint"] == "c3"

# Refusals. The last one would be re-seeded by the editor on its next load, so
# deleting it silently undoes itself; an unknown id is not a delete at all.
assert cp.delete_patch([three[0]], "c1", "c1") is None
assert cp.delete_patch(three, "nope", "c3") is None
assert cp.delete_patch(None, "c1", None) is None

# The input list is not mutated -- the caller still holds the pre-delete state
# for its error path.
assert [c["id"] for c in three] == ["c1", "c2", "c3"]

# ── auto-labels survive a delete: [V1, V3] must not produce a SECOND V3 ──────
assert cp.make_entry(row(), [])["label"] == "V1"
assert cp.make_entry(row(), [{"label": "V1"}, {"label": "V2"}])["label"] == "V3"
assert cp.make_entry(row(), [{"label": "V1"}, {"label": "V3"}])["label"] == "V4"
# A renamed version carries no number, so the count still moves things along.
assert cp.make_entry(row(), [{"label": "With gable"}, {"label": "V2"}])["label"] == "V3"
assert cp.make_entry(row(), [{"label": "With gable"}])["label"] == "V2"

# ── A recomputed total lands on the row AND the active version ──────────────
# The quote screen rebuilds the price from the row's own draft_state (a stored
# total can predate a pricing fix) and showed the corrected figure without ever
# writing it back, so the home card and the PDF kept printing the old one:
# "I see the new price ... but when I go back to the home screen the new price
# and quote did not save" (user, 2026-09-13).
_row = {
    "total_price": 91353.0,
    "active_checkpoint": "v2",
    "checkpoints": [
        {"id": "v1", "label": "V1", "total_price": 91353.0},
        {"id": "v2", "label": "V2", "total_price": 91353.0},
    ],
}

p = cp.reprice_patch(_row, 97840.0)
assert p["total_price"] == 97840.0, "the row's live column must move"
_after = {c["id"]: c["total_price"] for c in p["checkpoints"]}
assert _after["v2"] == 97840.0, (
    "the ACTIVE version must move too — the row's live columns mirror it, and "
    "switching away and back copies them straight back"
)
assert _after["v1"] == 91353.0, (
    "an inactive version keeps the price ITS design was quoted at — that is "
    "what makes a version worth restoring"
)

# No active pointer: patch the row, touch no version, never throw.
_orphan = cp.reprice_patch({"checkpoints": [{"id": "v1", "total_price": 1.0}]}, 42.0)
assert _orphan["total_price"] == 42.0
assert "checkpoints" not in _orphan or _orphan["checkpoints"][0]["total_price"] == 1.0

# A row from before checkpoints existed still reprices.
assert cp.reprice_patch({}, 55.0)["total_price"] == 55.0

print("checkpoints: a recomputed total reaches the row and the active version")

print("checkpoints: append pairs config with render, activate restores all four")
sys.exit(0)
