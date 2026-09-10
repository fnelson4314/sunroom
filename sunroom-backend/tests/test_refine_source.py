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
assert re.search(r"cps = checkpoints\.with_appended_render\(\s*\n\s*fresh\.get\(\"checkpoints\"\), fresh\.get\(\"active_checkpoint\"\)", body), \
    "the checkpoint update must read from the re-read row too"
assert 'row.get("checkpoints")' not in body, "the stale row must not feed the checkpoint write"

print("refine: source url is scoped to the session, and the append writes from a fresh read")
