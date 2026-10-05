"""The example-photo routes (app/routers/gallery.py). No network, no DB.

Run: ./venv/Scripts/python.exe tests/test_gallery.py

These photos are past customers' homes. What matters here is what can LEAK:
a path the client controls must never reach the storage signer unchecked, the
labelers' free-text notes never ship to the iPad, and only an admin may change
a tag or un-hide a photo.
"""
import inspect
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SUPABASE_URL", "https://ci.invalid")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "x")

from fastapi import HTTPException  # noqa: E402

from app.auth import require_admin  # noqa: E402
from app.routers import gallery  # noqa: E402

GOOD = "0123456789abcdef"


class FakeBucket:
    def __init__(self):
        self.signed = []

    def create_signed_urls(self, paths, ttl):
        self.signed.append((paths, ttl))
        return [{"path": p, "signedURL": f"https://signed/{p}", "error": None} for p in paths]


class FakeStorage:
    def __init__(self):
        self.bucket = FakeBucket()

    def from_(self, name):
        assert name == "gallery", "example photos must come from the PRIVATE gallery bucket"
        return self.bucket


class FakeQuery:
    def __init__(self, rows):
        self.rows = rows

    def select(self, *_):
        return self

    def eq(self, k, v):
        self.rows = [r for r in self.rows if r.get(k, False) == v]
        return self

    def range(self, a, b):
        self.rows = self.rows[a:b + 1]
        return self

    def limit(self, n):
        self.rows = self.rows[:n]
        return self

    def execute(self):
        return type("R", (), {"data": self.rows})()


class FakeSupabase:
    def __init__(self, rows):
        self.rows = rows
        self.storage = FakeStorage()

    def table(self, name):
        assert name == "gallery_photos"
        return FakeQuery(list(self.rows))


rows = [
    {"id": GOOD, "tags": {"usable": "yes", "note": "agent musing"}, "reviewed": False, "hidden": False},
    {"id": "f" * 16, "tags": {"usable": "yes"}, "reviewed": True, "hidden": True},
]
fake = FakeSupabase(rows)
gallery.supabase = fake

# The index: hidden photos never listed, notes never shipped.
idx = gallery.gallery_index(None)
assert [r["id"] for r in idx] == [GOOD], "a hidden photo must not reach the app"
assert "note" not in idx[0]["tags"], "the labelers' notes are not for the iPad"

# Signed URLs: only well-formed ids reach the signer, and nothing path-like.
out = gallery.gallery_urls(gallery.UrlRequest(ids=[GOOD, "../renders/house-photos/x", GOOD, "ABC"]), None)
paths, ttl = fake.storage.bucket.signed[-1]
assert paths == [f"thumb/{GOOD}.webp"], paths
assert out == {GOOD: f"https://signed/thumb/{GOOD}.webp"}
assert ttl <= 3600, "a signed link to a customer's house should expire within the appointment"
assert gallery.gallery_urls(gallery.UrlRequest(ids=["nope"]), None) == {}

try:
    gallery.UrlRequest(ids=[GOOD] * (gallery.MAX_URLS + 1))
    raise AssertionError("an unbounded id list must be refused")
except Exception as e:
    assert "AssertionError" not in type(e).__name__

# Corrections are admin-only, and a malformed id is a 404 before any query.
dep = inspect.signature(gallery.correct_photo).parameters["_"].default
assert getattr(dep, "dependency", None) is require_admin, "only an admin may change tags or hide a photo"
try:
    gallery.correct_photo("../x", gallery.Correction(hidden=True), None)
    raise AssertionError("expected 404")
except HTTPException as e:
    assert e.status_code == 404

print("gallery routes: all checks passed")
