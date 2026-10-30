"""The refine path's two safety rules. No network, no DB, no AI credits.

    python tests/test_refine_source.py

Both are STRUCTURAL — they read app/tasks.py as text — because the code they
guard sits in the middle of a function that calls Replicate, uploads to storage
and takes about two minutes. There is no way to exercise it for free, and both
bugs are silent: one sends an attacker-chosen url to the image model, the other
loses a render that a rep watched being made.
"""
import os, re, sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
src = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                        "app", "tasks.py"), encoding="utf-8").read()
body = src[src.index("def refine_render("):src.index("def generate_sunroom(")]

# ── 1. the client's source_render_url is checked against this session ────────
# It names the image the model fetches and edits, and the output is stored on
# this row. Unvalidated it could be any url on the internet.
guard = re.search(r"if source_render_url and urls and source_render_url not in urls:\s*\n\s*raise", body)
assert guard, "refine must reject a source_render_url that is not one of this session's renders"
assert guard.start() < body.index("src = source_render_url"), \
    "the guard has to run BEFORE src is chosen, or it guards nothing"

# ── 2. render_urls and checkpoints are written from a FRESH read ─────────────
# Both are read-modify-write, and `row` is ~2 minutes old by the time the model
# returns. Two refines in flight, or a refine overlapping a generation, each
# wrote from its own stale snapshot: one render, or a whole saved version, just
# vanished.
assert "new_urls = [*(latest or urls), out_url]" in body, \
    "the appended list must come from the re-read, not the pre-model row"
reread = body.index('"render_urls, render_url, checkpoints, active_checkpoint"')
assert reread < body.index("new_urls = ["), "the re-read must happen before the patch is built"
assert reread > body.index("out_url = supabase.storage"), \
    "re-reading BEFORE the model call re-opens the whole window it exists to close"
# The LIST comes from the re-read; the TARGET is the version the edit started
# on (QA 2026-10-29: a switch mid-call filed V2's edit under V1).
assert re.search(r"cps = checkpoints\.with_appended_render\(\s*\n\s*fresh\.get\(\"checkpoints\"\), started_on or fresh\.get\(\"active_checkpoint\"\)", body), \
    "the checkpoint update must read from the re-read row too, onto the version the edit started on"
assert 'started_on = row.get("active_checkpoint")' in body, "the target is taken from the row read BEFORE the model call"
assert "patch = {} if moved_on else" in body, "a version switched away from keeps its live columns"
assert 'row.get("checkpoints")' not in body, "the stale row must not feed the checkpoint write"

print("refine: source url is scoped to the session, and the append writes from a fresh read")

# -- 3. the instruction ENUMERATES NOTHING it wants left alone ---------------
# It used to end "Change nothing else -- the structure, framing, panel layout,
# doors, roof, house, yard and sky all stay exactly as they are", and three of
# those nouns are what the model stretched on a real touch-up (user,
# 2026-09-21). A noun in the instruction is a noun the model acts on: this
# project has "not a hinged entry door" painting hinged doors, and a door named
# on a wall the camera could not see painted eight generations running.
#
# Only the FIXED text is checked. What the rep types is interpolated at runtime
# and is theirs -- "make the roof darker" has to keep working.
i = body.index("prompt = (")
fixed = "".join(re.findall(r'"([^"]*)"', body[i : body.index("logger.info", i)])).lower()

for noun in ("structure", "framing", "panel layout", "doors", "roof",
             "yard", "sky", "house"):
    assert noun not in fixed, (
        f"the refine instruction names {noun!r} among the things it wants "
        f"unchanged -- that is the enumeration this rule exists to prevent"
    )

# ...and no PRODUCT noun either. The old wording opened "In this photo of a
# sunroom", which is wrong for a screened porch and wronger for an open patio
# cover -- the same mislabelling the prompt sweep found in build_gpt_instruction
# on 2026-09-19. refine_render has no resolved noun to use, so it describes the
# subject by what is true of all three instead.
for noun in ("sunroom", "porch", "patio", "cover", "room"):
    assert noun not in fixed, (
        f"the refine instruction calls the subject a {noun!r}; it does not know "
        f"which of the three it is"
    )

assert len(fixed) < 400, (
    f"the refine instruction is {len(fixed)} chars. Short on purpose -- the "
    f"1900-char Kontext instruction measurably LOST its A/B."
)

print("refine: the instruction enumerates nothing and names no product type "
      f"({len(fixed)} chars of fixed text)")
