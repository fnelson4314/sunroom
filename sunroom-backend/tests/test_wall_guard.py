"""A save may not blank every wall of a design at once (user, 2026-10-20:
sessions whose walls step came back empty). Drives the REAL update_draft
against a fake table.  Run: ./venv/Scripts/python.exe tests/test_wall_guard.py
"""
import copy
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import app.routers.sessions as sessions  # noqa: E402

ID = "00000000-0000-4000-8000-00000000000a"


class Res:
    def __init__(self, data):
        self.data = data


class Query:
    def __init__(self, rows):
        self.rows, self.filters, self.patch = rows, [], None

    def select(self, *_a, **_k):
        return self

    def eq(self, k, v):
        self.filters.append(lambda r: r.get(k) == v)
        return self

    def neq(self, k, v):
        self.filters.append(lambda r: r.get(k) != v)
        return self

    def limit(self, _n):
        return self

    def update(self, patch):
        self.patch = patch
        return self

    def execute(self):
        hit = [r for r in self.rows if all(f(r) for f in self.filters)]
        if self.patch is not None:
            for r in hit:
                r.update(copy.deepcopy(self.patch))
        return Res([copy.deepcopy(r) for r in hit])


def wall(i, w=""):
    return {"id": i, "widthIn": w, "units": 2 if w else 1}


def state(width, n=3, ids="ABC", roof="studio"):
    ws = [wall(i, width) for i in ids]
    return {"numberOfWalls": n, "roofStyle": roof, "walls": ws,
            "screenRoom": {"walls": [wall(i, width) for i in ids]}, "_meta": {"step": "5"}}


def save(new):
    rows = [{"id": ID, "house_photo_url": None, "draft_state": state("120")}]

    class DB:
        def table(self, _n):
            return Query(rows)

    sessions.supabase = DB()
    sessions.load_owned_session = lambda sid, me, *_cols: rows[0]
    sessions.update_draft(ID, sessions.UpdateDraftRequest(draft_state=new), me=None)
    return rows[0]["draft_state"]


# Every wall blanked, same count: the row keeps its walls.
kept = save(state(""))
assert [w["widthIn"] for w in kept["walls"]] == ["120"] * 3, kept
assert [w["widthIn"] for w in kept["screenRoom"]["walls"]] == ["120"] * 3

# A real edit (one wall resized) goes through.
edit = state("120")
edit["walls"][0]["widthIn"] = "96"
assert save(edit)["walls"][0]["widthIn"] == "96"

# The rep changed the wall count: the new blank walls are theirs.
assert save(state("", n=2, ids="AB"))["walls"][0]["widthIn"] == ""

# A patio cover has no walls.
assert save(state("", roof="roof_only"))["walls"][0]["widthIn"] == ""

print("wall guard: a save that blanks every wall keeps the row's walls; edits, count changes and covers go through")


# ── draft_patch: only the keys that changed are merged (QA 2026-10-29) ─────
# Two tabs, or a manager on Override, each sent a WHOLE draft_state, so the
# second save rolled back a field only the first had changed.
def save_patch(patch):
    rows = [{"id": ID, "house_photo_url": None,
             "draft_state": {**state("120"), "customerName": "A", "customerEmail": "old@x"}}]

    class DB:
        def table(self, _n):
            return Query(rows)

    sessions.supabase = DB()
    sessions.load_owned_session = lambda sid, me, *_cols: rows[0]
    sessions.update_draft(ID, sessions.UpdateDraftRequest(draft_patch=patch), me=None)
    return rows[0]


row = save_patch({"customerEmail": "new@x"})
assert row["draft_state"]["customerName"] == "A", "a patch must not touch keys it does not carry"
assert row["draft_state"]["customerEmail"] == "new@x"
assert row["customer_email"] == "new@x" and row["customer_name"] == "A"
assert row["draft_state"]["walls"][0]["widthIn"] == "120", "the walls stay as the row had them"
print("draft_patch: merges only the changed keys into the row's own draft")
