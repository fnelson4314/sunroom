"""The contract names WHO DID THE SESSION, so the row has to remember them.

user, 2026-09-19: "the champion rep shouldn't be pulled from who's currently
logged in, its who the session belongs to and who did the session". The app
read the signed-in account's display name straight off its Auth context, so an
admin reviewing a rep's design printed their OWN name on that customer's
contract.

The fix is that `configurations.salesperson_name` is stamped at INSERT from
the verified token. Two properties matter and neither is obvious from reading
the route:

  1. It is written on CREATE and nowhere else. An update path that wrote it
     would replace the record of who did the job with whoever last touched the
     row -- which is the original bug, moved into the database where it is
     permanent.
  2. A database that has not run the migration must still be able to create a
     session. This is the app's front door; 500ing it over a contract field
     would be far worse than a blank Champion Rep line.

Run: ./venv/Scripts/python.exe tests/test_salesperson_name.py
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import app.routers.sessions as sessions  # noqa: E402


class FakeExecute:
    def __init__(self, data):
        self.data = data


class FakeTable:
    """Rejects an unknown column the way PostgREST does, on execute()."""

    def __init__(self, log, known):
        self.log = log
        self.known = known
        self._row = None

    def insert(self, row):
        self._row = row
        return self

    def execute(self):
        self.log.append(dict(self._row))
        unknown = set(self._row) - self.known
        if unknown:
            raise RuntimeError(
                f"Could not find the '{sorted(unknown)[0]}' column of "
                f"'configurations' in the schema cache"
            )
        return FakeExecute([{"id": "row-1", **self._row}])


class FakeSupabase:
    def __init__(self, known):
        self.log = []
        self.known = known

    def table(self, _name):
        return FakeTable(self.log, self.known)


MIGRATED = {"status", "salesperson_id", "salesperson_name", "draft_state"}
LEGACY = MIGRATED - {"salesperson_name"}

ROW = {
    "status": "saved_draft",
    "salesperson_id": "rep-1",
    "salesperson_name": "Kevin Nelson",
    "draft_state": {},
}


def run(known, row):
    fake = FakeSupabase(known)
    real = sessions.supabase
    sessions.supabase = fake
    try:
        result = sessions._insert_configuration(dict(row))
    finally:
        sessions.supabase = real
    return fake.log, result


# ── A migrated database stores the name, in ONE insert ──────────────────────
log, result = run(MIGRATED, ROW)
assert len(log) == 1, f"a healthy insert must not retry (got {len(log)} attempts)"
assert log[0]["salesperson_name"] == "Kevin Nelson"
assert result.data[0]["salesperson_name"] == "Kevin Nelson"

# ── A database WITHOUT the column still creates the session ─────────────────
# The whole appointment hangs off this insert. Losing the rep's name costs a
# blank line the rep fills in; losing the insert costs the appointment.
log, result = run(LEGACY, ROW)
assert len(log) == 2, f"expected one failed attempt then a retry, got {len(log)}"
assert "salesperson_name" in log[0], "the first attempt should try the column"
assert "salesperson_name" not in log[1], "the retry must drop it"
assert log[1]["salesperson_id"] == "rep-1", "and change nothing else"
assert result.data[0]["id"] == "row-1"

# ── A real failure is NOT swallowed ─────────────────────────────────────────
# The retry exists for one missing column. An insert that fails for any other
# reason has to surface, or a broken write looks like a successful save.
try:
    run(LEGACY - {"draft_state"}, ROW)
except RuntimeError as e:
    assert "draft_state" in str(e) or "salesperson_name" in str(e)
else:
    raise AssertionError("a genuinely bad insert must still raise")

# A row that never carried the name must not be retried at all: retrying an
# unrelated failure would double-write the session on a transient error.
fake = FakeSupabase(set())
real = sessions.supabase
sessions.supabase = fake
try:
    try:
        sessions._insert_configuration({"status": "draft"})
    except RuntimeError:
        pass
    else:
        raise AssertionError("expected the fake to reject an unknown column")
finally:
    sessions.supabase = real
assert len(fake.log) == 1, "no retry when there was no salesperson_name to drop"

# ── STRUCTURAL: the name is written on CREATE and nowhere else ──────────────
SRC = open(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "routers",
                 "sessions.py"),
    encoding="utf8",
).read()

writes = re.findall(r'"salesperson_name":\s*([^,\n]+)', SRC)
assert writes, "nothing writes salesperson_name any more"

# BOTH create paths, not just one. A session can be born two ways -- Save
# draft and Generate -- and a stamp missing from either leaves those rows
# permanently anonymous, with nothing on screen to say so. Found by mutation:
# deleting the write from save_draft passed every other check here.
def body_of(name):
    start = SRC.index(f"def {name}(")
    return SRC[start : SRC.index("\n@router", start)]


for fn in ("save_draft", "create_session"):
    assert '"salesperson_name"' in body_of(fn), (
        f"{fn}() creates a session without recording who did it"
    )
for w in writes:
    assert w.strip() == "me.display_name", (
        f"salesperson_name must come from the verified token, got {w.strip()}"
    )

# Every write has to be inside a row handed to _insert_configuration. An
# UPDATE carrying it would overwrite the record of who did the job.
for m in re.finditer(r'"salesperson_name"', SRC):
    head = SRC.rfind("def ", 0, m.start())
    fn = SRC[head : SRC.index("(", head)].replace("def ", "").strip()
    assert fn in ("save_draft", "create_session", "_insert_configuration"), (
        f"salesperson_name is written in {fn}(), which is not a create path"
    )

# ...and the helper itself only ever inserts. An `.update()` in here would
# make every caller a write path for a field that must never be rewritten.
start = SRC.index("def _insert_configuration")
body = SRC[start : SRC.index("\ndef ", start + 1)]
assert ".insert(" in body, "the helper stopped inserting"
assert ".update(" not in body, "the helper must only ever insert"

# -- BEHAVIOURAL: both create paths actually RUN ----------------------------
# Everything above this line greps create_session() or drives the helper. It
# never CALLED the route -- so when the refactor that introduced
# _insert_configuration left a trailing `.execute()` on create_session's call
# site, every POST /sessions/ wrote its row and then 500'd on
# "'APIResponse' object has no attribute 'execute'". The rep saw a failure,
# retried, and each retry left another orphan row: 10 of them in one
# appointment on 2026-09-21. A helper that already executes can only be
# checked by calling what calls it.
me = sessions.Identity(salesperson_id="rep-1", display_name="Kevin Nelson")
for name, call in (
    ("save_draft", lambda: sessions.save_draft(
        sessions.SaveDraftRequest(session_name="x", draft_state={}), me)),
    ("create_session", lambda: sessions.create_session(
        sessions.CreateSessionRequest(draft_state={}, selected_options=[]), me)),
):
    fake = FakeSupabase(MIGRATED | {"session_name", "customer_name",
                                    "customer_email", "product_line_id",
                                    "selected_options", "width_ft", "depth_ft",
                                    "height_ft", "total_price", "notes",
                                    "house_photo_url"})
    real = sessions.supabase
    sessions.supabase = fake
    try:
        out = call()
    finally:
        sessions.supabase = real
    assert out and out.get("id") == "row-1", f"{name}() did not return the row"
    assert len(fake.log) == 1, f"{name}() wrote {len(fake.log)} rows, expected 1"

print(
    "salesperson_name: stamped from the verified token at CREATE only, "
    "a database without the column still creates the session, "
    "and a genuinely bad insert still raises"
)
