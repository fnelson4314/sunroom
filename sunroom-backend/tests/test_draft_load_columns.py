"""GET /sessions/draft/load must return what the CONFIGURATOR needs to re-seed.

DesignSession is in-memory only, so a browser refresh on /configure wipes
draftId, lastRender and furthestStep. The config rehydrates from draft_state,
but nothing tells the context a render EXISTS -- and FlowNav gates Design on
lastRender and Quote on lastRender||quoteDraft, so both grey out and the rep is
stranded on the configurator (user, 2026-09-13).

The frontend fix read draft.render_urls off this response and silently did
nothing, because the endpoint selected only
"id, session_name, draft_state, created_at, salesperson_id". A field that is
never selected is undefined, not an error -- the seeding just never ran.

Run: ./venv/Scripts/python.exe tests/test_draft_load_columns.py
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

SRC = open(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "routers", "sessions.py"),
    encoding="utf8",
).read()

block = SRC[SRC.index("def load_draft("):]
block = block[: block.index("# ─── Checkpoints")] if "# ─── Checkpoints" in block else block[:4000]

# Every column the configurator's re-seed reads.
for col in ("render_url", "render_urls", "house_photo_url", "active_checkpoint"):
    assert re.search(rf"\b{col}\b", block), (
        f"draft/load no longer selects {col} — the configurator's flow re-seed "
        f"reads it off this response and will silently stop running"
    )

# The checkpoints ARRAY must NOT be returned. It is 326KB on a row whose
# render_key embeds a base64 data-uri photo, on top of a 159KB draft_state, and
# the configurator fetches this on every open.
assert 'row.pop("checkpoints"' in block, (
    "the checkpoints array must be popped before the response leaves"
)
assert "active_render_key" in block, "the derived active key is gone"

# ── The derivation itself ───────────────────────────────────────────────────
def derive(checkpoints, active):
    return next(
        (
            c.get("render_key") or ""
            for c in checkpoints
            if isinstance(c, dict) and c.get("id") == active
        ),
        "",
    )

cps = [
    {"id": "v1", "render_key": "key-one"},
    {"id": "v2", "render_key": "key-two"},
]
assert derive(cps, "v2") == "key-two", "must take the ACTIVE checkpoint's key"
assert derive(cps, "v1") == "key-one"
# An unknown / missing active pointer degrades to "", never throws. Seeding ""
# makes the design compare as CHANGED, which is wrong but recoverable; throwing
# would 500 the configurator open.
assert derive(cps, "nope") == ""
assert derive([], None) == ""
assert derive([None, "junk", {"id": "v1"}], "v1") == ""

print("draft/load: returns the render columns, derives the key, drops the array")
