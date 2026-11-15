"""Rep feedback (app/routers/feedback.py). No network, no DB.

Run: ./venv/Scripts/python.exe tests/test_feedback.py

What matters: WHO sent it comes from the token and nothing in the body can
change that, only an admin can read or decide, and the context blob stays
small (it must never carry a photo).
"""
import inspect
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SUPABASE_URL", "https://ci.invalid")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "x")

from pydantic import ValidationError  # noqa: E402

from app.auth import Identity, require_admin, require_identity  # noqa: E402
from app.routers import feedback  # noqa: E402


class Res:
    def __init__(self, data):
        self.data = data


class Table:
    def __init__(self):
        self.inserted, self.updated = [], []

    def insert(self, row):
        self.inserted.append(row)
        self._res = Res([{**row, "id": "f1"}])
        return self

    def update(self, patch):
        self.updated.append(patch)
        self._res = Res([{"id": "f1", **patch}])
        return self

    def eq(self, *_):
        return self

    stored_prompt = ""

    def select(self, *_):
        self._res = Res([{"prompt": self.stored_prompt}])
        return self

    def limit(self, *_):
        return self

    def execute(self):
        return self._res


class Db:
    def __init__(self):
        self.t = Table()

    def table(self, name):
        assert name == "feedback"
        return self.t


db = Db()
feedback.supabase = db

me = Identity(salesperson_id="rep-1", email="rep@x.com", display_name="Rep One")
body = feedback.FeedbackIn.model_validate({
    "kind": "bug",
    "description": "  The quote froze  ",
    "submitter_email": "boss@x.com",  # a spoof the model must drop
    "submitter_id": "someone-else",
})
assert feedback.submit_feedback(body, me) == {"id": "f1"}
row = db.t.inserted[-1]
assert row["submitter_id"] == "rep-1" and row["submitter_email"] == "rep@x.com", row
assert row["description"] == "The quote froze", row
assert row["prompt"] == "", "the agent prompt starts EMPTY: the owner writes it, never the rep"

for bad in ({"kind": "rant", "description": "abc"},
            {"kind": "bug", "description": ""},
            {"kind": "bug", "description": "abc", "context": {"photo": "x" * 5000}}):
    try:
        feedback.FeedbackIn.model_validate(bad)
        raise AssertionError(f"accepted {bad.keys()}")
    except ValidationError:
        pass

# Admin-only reads and decisions; any signed-in rep may submit.
def dep(fn, name):
    return inspect.signature(fn).parameters[name].default.dependency

assert dep(feedback.submit_feedback, "me") is require_identity
assert dep(feedback.list_feedback, "_") is require_admin, "only an admin reads feedback"
assert dep(feedback.update_feedback, "_") is require_admin, "only an admin decides"

from fastapi import HTTPException  # noqa: E402
try:
    feedback.update_feedback("00000000-0000-0000-0000-000000000001",
                             feedback.FeedbackPatch(status="approved"), me)
    raise AssertionError("approved a card whose prompt nobody wrote")
except HTTPException as e:
    assert e.status_code == 400

out = feedback.update_feedback(
    "00000000-0000-0000-0000-000000000001",
    feedback.FeedbackPatch(status="approved", prompt="Fix the quote freeze"), me)
assert out["decided_at"] and out["prompt"] == "Fix the quote freeze"
feedback.update_feedback("00000000-0000-0000-0000-000000000001",
                         feedback.FeedbackPatch(status="new"), me)
assert db.t.updated[-1]["decided_at"] is None, "back to new clears the decision time"

print("feedback: identity from the token, admin-only review, small context")
