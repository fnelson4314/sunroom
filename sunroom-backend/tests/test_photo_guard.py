"""No two sessions share a house photo (user, 2026-10-20).

A session kept its points and showed ANOTHER session's house, and it came back
a minute after the row was repaired: a browser tab holding the other design in
memory kept auto-saving its photo onto this row. Every upload has its own file
name, so a photo url another row already uses can only be that mistake. The
draft save and the session update refuse it and keep the row's own photo,
while the rest of the save still lands.

Drives the REAL route handlers against a fake table.
Run: ./venv/Scripts/python.exe tests/test_photo_guard.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import app.routers.sessions as sessions  # noqa: E402

OWN, OTHER, NEW = "https://x/own.jpg", "https://x/other.jpg", "https://x/new.jpg"


class Res:
    def __init__(self, data):
        self.data = data


class Query:
    def __init__(self, db):
        self.db, self.filters, self.patch = db, [], None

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
        rows = [r for r in self.db if all(f(r) for f in self.filters)]
        if self.patch is not None:
            for r in rows:
                r.update(self.patch)
        return Res([dict(r) for r in rows])


class DB:
    def __init__(self):
        self.rows = [
            {"id": "a", "house_photo_url": OWN, "draft_state": {}},
            {"id": "b", "house_photo_url": OTHER, "draft_state": {}},
        ]

    def table(self, _n):
        return Query(self.rows)


def fresh():
    db = DB()
    sessions.supabase = db
    sessions.load_owned_session = lambda sid, me, *_cols: next(r for r in db.rows if r["id"] == sid)
    return db


A = "00000000-0000-4000-8000-00000000000a"


def row(db, i):
    return next(r for r in db.rows if r["id"] == i)


# The uuid check runs first; give the fake rows real ids.
def ids(db):
    row(db, "a")["id"] = A
    return db


# 1. Another session's photo is refused; the config edit still lands, and the
#    copy inside draft_state is put back to the row's own photo.
db = ids(fresh())
sessions.update_draft(A, sessions.UpdateDraftRequest(
    session_name="kept", house_photo_url=OTHER,
    draft_state={"walls": [1], "_meta": {"photoUri": OTHER}}), me=None)
r = row(db, A)
assert r["house_photo_url"] == OWN, r
assert r["session_name"] == "kept" and r["draft_state"]["walls"] == [1]
assert r["draft_state"]["_meta"]["photoUri"] == OWN, r["draft_state"]

# 2. A genuinely new photo (a re-take) goes through.
db = ids(fresh())
sessions.update_draft(A, sessions.UpdateDraftRequest(
    house_photo_url=NEW, draft_state={"_meta": {"photoUri": NEW}}), me=None)
assert row(db, A)["house_photo_url"] == NEW
assert row(db, A)["draft_state"]["_meta"]["photoUri"] == NEW

# 3. The row's own photo re-sent is fine (every auto-save does this).
db = ids(fresh())
sessions.update_draft(A, sessions.UpdateDraftRequest(house_photo_url=OWN), me=None)
assert row(db, A)["house_photo_url"] == OWN

# 4. The session update route refuses it too, and keeps the other fields.
db = ids(fresh())
sessions.update_session(A, sessions.UpdateSessionRequest(
    house_photo_url=OTHER, deal_note="n"), me=None)
assert row(db, A)["house_photo_url"] == OWN and row(db, A)["deal_note"] == "n"

print("photo guard: another session's photo is refused on both routes; a new one and the row's own go through")
