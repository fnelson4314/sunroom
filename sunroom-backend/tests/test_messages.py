"""Live sessions and manager chat (messages.py, sessions.py live routes).
No network, no DB.

Run: ./venv/Scripts/python.exe tests/test_messages.py

What matters:
  - a message's DIRECTION comes from who owns the session, and the sender from
    the token, never the body;
  - marking read only clears the half of the thread addressed to the reader;
  - only the session's OWNER can report presence (an admin looking at a rep's
    session must not overwrite where the rep is);
  - an explicit save, and nothing else on the draft route, clears auto_created.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SUPABASE_URL", "https://ci.invalid")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "x")

from app.auth import Identity  # noqa: E402
from app.routers import messages, sessions  # noqa: E402


class Res:
    def __init__(self, data):
        self.data = data


class Q:
    def __init__(self, db, name):
        self.db, self.name, self.filters, self.op, self.payload = db, name, [], "select", None

    def select(self, *_):
        return self

    def insert(self, row):
        self.op, self.payload = "insert", row
        return self

    def update(self, patch):
        self.op, self.payload = "update", patch
        return self

    def eq(self, k, v):
        self.filters.append(("eq", k, v))
        return self

    def neq(self, k, v):
        self.filters.append(("neq", k, v))
        return self

    def is_(self, k, v):
        self.filters.append(("is", k, v))
        return self

    def in_(self, *_):
        return self

    def order(self, *_, **__):
        return self

    def limit(self, *_):
        return self

    def execute(self):
        self.db.calls.append((self.name, self.op, self.payload, self.filters))
        if self.op == "insert":
            return Res([{**self.payload, "id": "m1"}])
        return Res([{"id": "s1", "status": "saved_draft"}])


class Db:
    def __init__(self):
        self.calls = []

    def table(self, name):
        return Q(self, name)


rep = Identity(salesperson_id="rep-1", email="rep@x.com", display_name="Rep One")
boss = Identity(salesperson_id="boss-1", email="boss@x.com", is_admin=True,
                display_name="Boss")
SID = "11111111-1111-1111-1111-111111111111"
owned = lambda *a, **k: {"id": SID, "salesperson_id": "rep-1"}  # noqa: E731

for mod in (messages, sessions):
    mod.load_owned_session = owned

# ── direction and sender ─────────────────────────────────────────────────────
db = Db()
messages.supabase = db
m = messages.send(SID, messages.MessageIn(body="  Check wall C height  "), boss)
assert m["to_rep"] is True and m["sender_id"] == "boss-1", m
assert m["body"] == "Check wall C height" and m["rep_id"] == "rep-1", m
m = messages.send(SID, messages.MessageIn(body="On it"), rep)
assert m["to_rep"] is False and m["sender_id"] == "rep-1", m

# ── mark read: only the half addressed to me ─────────────────────────────────
db.calls.clear()
messages.mark_read(SID, rep)
(_, op, patch, f), = db.calls
assert op == "update" and ("eq", "to_rep", True) in f and ("neq", "sender_id", "rep-1") in f, f
db.calls.clear()
messages.mark_read(SID, boss)
(_, _, _, f), = db.calls
assert ("eq", "to_rep", False) in f, "an admin reading a rep's session reads the REP's replies"
db.calls.clear()
messages.mark_read(SID, Identity(salesperson_id="other-rep"))
assert db.calls == [], "a non-owner, non-admin has no half of this thread"

# ── presence: owner only ─────────────────────────────────────────────────────
db = Db()
sessions.supabase = db
body = sessions.LiveRequest(screen="configure", step=5, wall="C",
                            capture=[[0.1, 0.2]] * 60)
assert sessions.post_live(SID, body, boss) == {"ok": False}
assert db.calls == [], "an admin watching must never overwrite the rep's presence"
assert sessions.post_live(SID, body, rep) == {"ok": True}
(_, op, patch, _), = db.calls
assert patch["live"]["screen"] == "configure" and patch["live"]["at"], patch
assert len(patch["live"]["capture"]) == 40, "capture is capped"

# ── auto_created: set on create, cleared only by an explicit save ────────────
saved = []
sessions._insert_configuration = lambda row: (saved.append(row), Res([{"id": "s1"}]))[1]
sessions.save_draft(sessions.SaveDraftRequest(
    session_name="x", draft_state={}, auto_created=True), rep)
assert saved[-1]["auto_created"] is True
sessions.save_draft(sessions.SaveDraftRequest(session_name="x", draft_state={}), rep)
assert "auto_created" not in saved[-1], "a normal save draft is never auto"

db.calls.clear()
sessions.update_draft(SID, sessions.UpdateDraftRequest(draft_state={"a": 1}), rep)
assert "auto_created" not in db.calls[-1][2], "an AUTO-save must not make the row permanent"
sessions.update_draft(SID, sessions.UpdateDraftRequest(session_name="Smith", confirm=True), rep)
assert db.calls[-1][2]["auto_created"] is False

print("PASS test_messages")
