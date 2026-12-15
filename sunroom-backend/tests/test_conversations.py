"""Conversations per rep and manager notifications (messages.py, 2026-12-15).
No network, no DB: an in-memory table and the real router behind a TestClient.

Run: ./venv/Scripts/python.exe tests/test_conversations.py

What matters:
  - a manager's inbox has one row per rep, newest first, with what is unread
    FOR THE MANAGER; reps with no messages yet come after, so one can be started;
  - a rep sees only their own conversation, and cannot read or write another's;
  - a message can be about no design; one about a design must be that rep's;
  - reading clears only what was sent to the reader;
  - a rep's message notifies every manager device (not the sender's, not a
    rep's), a manager's message notifies nobody, and a dead token is dropped;
  - /messages/people is not swallowed by the old /messages/{session_id} route;
  - the old /unread never offers a thread with no design (an old app would
    open it by id).
"""
import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SUPABASE_URL", "https://ci.invalid")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "x")

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import auth  # noqa: E402
from app.auth import Identity  # noqa: E402
from app.routers import messages  # noqa: E402

BOSS, DAD, JOE = "a0000000-0000-0000-0000-000000000001", "b0000000-0000-0000-0000-000000000002", "c0000000-0000-0000-0000-000000000003"
MOM = "f0000000-0000-0000-0000-00000000000f"  # a second manager
S_DAD = "d0000000-0000-0000-0000-00000000000d"
S_JOE = "e0000000-0000-0000-0000-00000000000e"


class Res:
    def __init__(self, data):
        self.data = data


class Q:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.op, self.payload, self.filters, self.desc, self.n = "select", None, [], False, None

    def select(self, *_):
        return self

    def insert(self, row):
        self.op, self.payload = "insert", row
        return self

    def upsert(self, row):
        self.op, self.payload = "upsert", row
        return self

    def update(self, patch):
        self.op, self.payload = "update", patch
        return self

    def delete(self):
        self.op = "delete"
        return self

    def eq(self, k, v):
        self.filters.append(lambda r: r.get(k) == v)
        return self

    def neq(self, k, v):
        self.filters.append(lambda r: r.get(k) != v)
        return self

    def is_(self, k, v):
        assert v == "null"
        self.filters.append(lambda r: r.get(k) is None)
        return self

    def in_(self, k, vs):
        vs = list(vs)
        self.filters.append(lambda r: r.get(k) in vs)
        return self

    def order(self, k, desc=False):
        self.key, self.desc = k, desc
        return self

    def limit(self, n):
        self.n = n
        return self

    def execute(self):
        rows = self.db.tables.setdefault(self.name, [])
        hit = [r for r in rows if all(f(r) for f in self.filters)]
        if self.op == "insert":
            row = {"id": f"m{len(rows) + 1}", "created_at": f"2026-12-15T18:{len(rows):02d}:00Z",
                   "read_at": None, **self.payload}
            rows.append(row)
            return Res([row])
        if self.op == "upsert":
            rows[:] = [r for r in rows if r["token"] != self.payload["token"]] + [dict(self.payload)]
            return Res([self.payload])
        if self.op == "update":
            for r in hit:
                r.update(self.payload)
            return Res(hit)
        if self.op == "delete":
            rows[:] = [r for r in rows if r not in hit]
            return Res(hit)
        if getattr(self, "key", None):
            hit = sorted(hit, key=lambda r: r.get(self.key) or "", reverse=self.desc)
        return Res([dict(r) for r in hit[: self.n] if True] if self.n else [dict(r) for r in hit])


class Db:
    def __init__(self):
        self.tables = {
            "configurations": [
                {"id": S_DAD, "salesperson_id": DAD, "customer_name": "Smith", "session_name": "Smith sunroom"},
                {"id": S_JOE, "salesperson_id": JOE, "customer_name": "Jones", "session_name": "Jones"},
            ],
            "session_messages": [],
            "push_tokens": [
                {"token": "ExponentPushToken[boss-phone]", "salesperson_id": BOSS},
                {"token": "ExponentPushToken[boss-old-ipad]", "salesperson_id": BOSS},
                {"token": "ExponentPushToken[dad-ipad]", "salesperson_id": DAD},
                {"token": "ExponentPushToken[mom-phone]", "salesperson_id": MOM},
            ],
        }
        users = [
            SimpleNamespace(id=BOSS, email="boss@x.com", user_metadata={"full_name": "Boss"}, app_metadata={"role": "admin"}),
            SimpleNamespace(id=DAD, email="dad@x.com", user_metadata={"display_name": "Dad"}, app_metadata={}),
            SimpleNamespace(id=JOE, email="joe.rep@x.com", user_metadata={}, app_metadata={}),
            SimpleNamespace(id=MOM, email="mom@x.com", user_metadata={"name": "Mom"}, app_metadata={"role": "admin"}),
        ]
        self.auth = SimpleNamespace(admin=SimpleNamespace(list_users=lambda: users))

    def table(self, name):
        return Q(self, name)


db = Db()
messages.supabase = db
messages._people_cache["at"] = 0.0
import app.database as database  # noqa: E402
database.supabase = db

pushed = []


def fake_push(token, title, body, data=None):
    pushed.append((token, title, body, data))
    return "gone" if "old-ipad" in token else "ok"


messages.push_to = fake_push

ME = {"who": None}
api = FastAPI()
api.include_router(messages.router, prefix="/messages")
api.dependency_overrides[auth.require_identity] = lambda: ME["who"]
client = TestClient(api)

boss = Identity(salesperson_id=BOSS, is_admin=True, display_name="Boss")
dad = Identity(salesperson_id=DAD, display_name="Dad")
joe = Identity(salesperson_id=JOE, email="joe.rep@x.com")
mom = Identity(salesperson_id=MOM, is_admin=True, display_name="Mom")


def as_(who):
    ME["who"] = who
    return client


# ── A rep messages from Home (no design): managers' devices are notified.
r = as_(dad).post(f"/messages/people/{DAD}", json={"body": "  Can you look at the Smith job?  "})
assert r.status_code == 200, r.text
m = r.json()
assert m["session_id"] is None and m["to_rep"] is False and m["mine"] is True
assert m["body"] == "Can you look at the Smith job?" and m["sender_id"] == DAD and m["sender_name"] == "Dad"
assert sorted(t for t, *_ in pushed) == ["ExponentPushToken[boss-old-ipad]", "ExponentPushToken[boss-phone]", "ExponentPushToken[mom-phone]"], pushed
assert all(p[1] == "Dad" and p[3] == {"kind": "message", "rep_id": DAD} for p in pushed), "title is the rep, tap opens his conversation"
assert not any(t["token"].endswith("old-ipad]") for t in db.tables["push_tokens"]), "a dead device is dropped"
pushed.clear()

# ── About a design: must be that rep's.
assert as_(dad).post(f"/messages/people/{DAD}", json={"body": "This one", "session_id": S_JOE}).status_code == 404, "not his design"
assert as_(boss).post(f"/messages/people/{DAD}", json={"body": "x", "session_id": S_JOE}).status_code == 400, "a manager cannot file Joe's design under Dad"
r = as_(dad).post(f"/messages/people/{DAD}", json={"body": "This one", "session_id": S_DAD})
assert r.status_code == 200 and r.json()["session_id"] == S_DAD
pushed.clear()

# ── A manager replies: to the rep, and nobody gets a push (the rep is with a
#    customer, and the other managers were not written to).
r = as_(mom).post(f"/messages/people/{DAD}", json={"body": "Mom here, looking"})
assert r.status_code == 200 and r.json()["to_rep"] is True
r = as_(boss).post(f"/messages/people/{DAD}", json={"body": "On it"})
assert r.status_code == 200 and r.json()["to_rep"] is True
assert pushed == [], "no push for a reply to a rep"

# ── A rep cannot reach another rep's conversation.
assert as_(dad).get(f"/messages/people/{JOE}").status_code == 404
assert as_(dad).post(f"/messages/people/{JOE}", json={"body": "hi"}).status_code == 404
assert as_(dad).post(f"/messages/people/{JOE}/read").status_code == 404
assert as_(dad).get("/messages/people/not%20an%20id").status_code in (400, 404)

# ── The manager's inbox: Dad first with 2 unread, Joe (never messaged) after.
inbox = as_(boss).get("/messages/people").json()
assert [c["rep_id"] for c in inbox] == [DAD, JOE], inbox
assert inbox[0]["name"] == "Dad" and inbox[0]["unread"] == 2 and inbox[0]["last_body"] == "On it" and inbox[0]["last_mine"], "Mom's reply to Dad is not unread for the boss"
assert inbox[1]["name"] == "joe.rep" and inbox[1]["last_at"] is None, "a rep with no messages yet, named without the whole email"
assert all(c["rep_id"] != BOSS for c in inbox), "managers are not in the inbox"

# ── The rep's own view: one conversation, the manager's reply unread.
mine = as_(dad).get("/messages/people").json()
assert len(mine) == 1 and mine[0]["rep_id"] == DAD and mine[0]["unread"] == 2 and mine[0]["name"] == "Your manager"
assert as_(joe).get("/messages/people").json()[0]["rep_id"] == JOE, "a rep with no messages still has a conversation to start"

# ── The conversation: oldest first, labelled with the design, mine flagged.
conv = as_(boss).get(f"/messages/people/{DAD}").json()
assert conv["name"] == "Dad"
assert [x["body"] for x in conv["messages"]] == ["Can you look at the Smith job?", "This one", "Mom here, looking", "On it"]
assert [x["session_label"] for x in conv["messages"]] == [None, "Smith", None, None]
assert [x["mine"] for x in conv["messages"]] == [False, False, False, True]

# ── Reading clears only what was sent to the reader.
as_(boss).post(f"/messages/people/{DAD}/read")
rows = db.tables["session_messages"]
assert all(r["read_at"] for r in rows if not r["to_rep"]), "the manager read Dad's two"
assert all(r["read_at"] is None for r in rows if r["to_rep"]), "both managers' replies are still unread for Dad"
assert as_(boss).get("/messages/people").json()[0]["unread"] == 0
assert as_(dad).get("/messages/people").json()[0]["unread"] == 2
as_(dad).post(f"/messages/people/{DAD}/read")
assert all(r["read_at"] for r in rows)

# ── The old /unread skips a message about no design.
as_(dad).post(f"/messages/people/{DAD}", json={"body": "From Home again"})
old = as_(boss).get("/messages/unread").json()
assert all(t["session_id"] for t in old), old
assert old == [], "the only unread one is about no design"

# ── The old per-design send still notifies the managers.
pushed.clear()
r = as_(dad).post(f"/messages/{S_DAD}", json={"body": "Old app"})
assert r.status_code == 200 and r.json()["rep_id"] == DAD
assert sorted(t for t, *_ in pushed) == ["ExponentPushToken[boss-phone]", "ExponentPushToken[mom-phone]"]

# ── A manager writing in their OWN conversation (they sell too) notifies the
#    other managers, never their own devices.
pushed.clear()
r = as_(boss).post(f"/messages/people/{BOSS}", json={"body": "Note to the team"})
assert r.status_code == 200 and r.json()["to_rep"] is False
assert [t for t, *_ in pushed] == ["ExponentPushToken[mom-phone]"], pushed

# ── A device registers for this account; another account signing in takes it.
assert as_(boss).post("/messages/push-token", json={"token": "nope-not-expo-token"}).status_code == 400
as_(boss).post("/messages/push-token", json={"token": "ExponentPushToken[shared-ipad]", "platform": "ios"})
as_(dad).post("/messages/push-token", json={"token": "ExponentPushToken[shared-ipad]", "platform": "ios"})
owners = [t["salesperson_id"] for t in db.tables["push_tokens"] if t["token"] == "ExponentPushToken[shared-ipad]"]
assert owners == [DAD]
as_(boss).post("/messages/push-token/remove", json={"token": "ExponentPushToken[shared-ipad]"})
assert any(t["token"] == "ExponentPushToken[shared-ipad]" for t in db.tables["push_tokens"]), "only the owner can remove it"
as_(dad).post("/messages/push-token/remove", json={"token": "ExponentPushToken[shared-ipad]"})
assert not any(t["token"] == "ExponentPushToken[shared-ipad]" for t in db.tables["push_tokens"])

print("PASS test_conversations")
