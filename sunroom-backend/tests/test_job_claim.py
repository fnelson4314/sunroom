"""A job sent twice must run ONCE.

2026-09-29, session 5bb85c0e: a Redis blip dropped a generate job between the
broker handing it over and Celery recording it. Nothing put it back, and the
rep watched "queued" for 7 minutes. The generate screen now re-sends a job that
sits at "queued" too long, which is only safe because the worker CLAIMS the row
(queued -> generating, one conditional update) and a second copy that finds it
already claimed leaves before spending anything.

This runs the REAL task body against a fake table, because the bug it guards
is the order and the condition of one update, and a text match on the source
cannot tell `.eq("status", "queued")` applied from merely written down.

    ./venv/Scripts/python.exe tests/test_job_claim.py
"""

import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import app.tasks as tasks


class Row:
    status = "queued"


class Query:
    """Just enough of supabase-py's builder: filters, then execute()."""

    def __init__(self, row, op, patch=None):
        self.row, self.op, self.patch, self.filters = row, op, patch, []

    def eq(self, col, val):
        self.filters.append(("eq", col, val))
        return self

    def neq(self, col, val):
        self.filters.append(("neq", col, val))
        return self

    def select(self, *_a, **_k):
        return self

    def execute(self):
        ok = all(
            (self.row.status == v) if kind == "eq" else (self.row.status != v)
            for kind, col, v in self.filters
            if col == "status"
        )

        class R:
            pass

        r = R()
        if self.op == "select":
            r.data = [{"status": self.row.status}]
        elif ok:
            self.row.status = self.patch.get("status", self.row.status)
            r.data = [{"status": self.row.status}]
        else:
            r.data = []
        return r


class Table:
    def __init__(self, row):
        self.row = row

    def select(self, *_a, **_k):
        return Query(self.row, "select")

    def update(self, patch):
        return Query(self.row, "update", patch)


class Fake:
    def __init__(self, row):
        self.row = row

    def table(self, _name):
        return Table(self.row)


class Stop(Exception):
    """Raised by the first thing AFTER the claim, to prove the job got past it."""


def run(row_status, retries=0):
    row = Row()
    row.status = row_status
    tasks.supabase = Fake(row)
    # The first call after the claim. Reaching it means the job RAN.
    reached = []
    def past_claim(*_a, **_k):
        reached.append(True)
        raise Stop()
    tasks.build_prompt = past_claim
    task = tasks.generate_sunroom
    task.push_request(retries=retries)
    try:
        out = task.run(
            session_id="5bb85c0e-c510-452a-90af-bb6973954ae9",
            house_photo_url="x", selected_option_ids=[],
            box_x1=0, box_y1=0, box_x2=1, box_y2=1,
        )
    except Exception as e:  # the failure path catches Stop and retries
        out = e
    finally:
        task.pop_request()
    return ("ran" if reached else out), row.status


# The first copy claims a queued row and runs.
out, status = run("queued")
assert out == "ran", f"a queued job must run, got {out!r}"

# A second copy finds it claimed and leaves without running anything.
out, status = run("generating")
assert out == {"status": "duplicate"}, f"a claimed job must not run twice, got {out!r}"
assert status == "generating", "the duplicate must not touch the running row"

# A cancelled row is not claimable either.
out, _ = run("cancelled")
assert isinstance(out, dict) and out["status"] in ("cancelled", "duplicate"), out

# A Celery RETRY is exempt: the failure path set the row to "failed" before
# retrying, and the retry has to be able to pick it back up.
out, status = run("failed", retries=1)
assert out == "ran", f"a retry must run whatever the row says, got {out!r}"

# ── the endpoint must not knock a RUNNING job back to "queued" ──────────────
# If it did, a re-send arriving after the original claimed the row would reset
# it, the re-sent copy would claim it too, and the customer pays for two renders.
gen = (Path(__file__).resolve().parents[1] / "app" / "routers" / "generate.py").read_text(encoding="utf-8")
assert re.search(
    r'update\(\{"status": "queued"\}\)\\\s*\n\s*\.eq\("id", body\.session_id\)\\\s*\n\s*\.neq\("status", "generating"\)',
    gen,
), '/generate/ must set "queued" only on a row that is not already generating'

# ── and it REFUSES a second start while one is running (QA 2026-10-29) ─────
# Queueing it anyway meant the claim above dropped it as a "duplicate" and the
# rep's NEW design was never drawn. Refused while the claim is fresh; a claim
# older than 15 minutes is a dead worker and is let through.
start = gen.index("def start_generation")
body = gen[start:gen.index("generate_sunroom.delay", start)]
assert 'cur.get("status") == "generating"' in body and "status_code=409" in body, \
    "/generate/ must refuse a start while this design's render is running"
assert "timedelta(minutes=15)" in body, "a stale claim must not block the design for ever"
tasks = (Path(__file__).resolve().parents[1] / "app" / "tasks.py").read_text(encoding="utf-8")
assert '"generating_since": _now_iso()' in tasks, "the claim must stamp when it started"
assert "_append_checkpoint(session_id, render_urls, render_key, design_snapshot)" in tasks, \
    "the checkpoint must be filed with the design taken at the claim"

print("job claim: a job sent twice runs once; a retry still runs; /generate/ never resets a running row")
