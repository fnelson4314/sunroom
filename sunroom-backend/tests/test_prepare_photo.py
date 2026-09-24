"""The house photo is resized IN MEMORY, and the bytes did not change.

    ./venv/Scripts/python.exe tests/test_prepare_photo.py

`prepare_and_mask` uploaded the resized JPEG to Supabase and returned a URL, and
every caller downloaded it straight back:

    resized_url, _ = prepare_and_mask(...)
    photo_bytes = client.get(resized_url).content

Two network hops per preview, per 3D-viewer solve, per refine and per generate,
for bytes that were already in memory -- plus a second upload for a bounding-box
mask that only ONE fallback branch ever reads, and an `inpaint-<uuid>.jpg` left
in the bucket that nothing reads again.

WHAT THIS PINS is the only thing that could actually regress: the composite,
the camera solve and the structure mask are all built from these bytes, so if
`prepare_photo` produced anything different from what the old path uploaded,
every render would move. It does not -- that is assertion 1, and it compares the
two paths directly rather than trusting that they look alike.
"""
import io
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from PIL import Image  # noqa: E402

import app.database as database  # noqa: E402
import app.replicate_service as rs  # noqa: E402


def a_photo(w, h):
    """A real JPEG, big enough that the resize branch actually fires."""
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        for x in range(w):
            px[x, y] = ((x * 7) % 256, (y * 11) % 256, ((x + y) * 3) % 256)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    return buf.getvalue()


class FakeResp:
    def __init__(self, content):
        self.content = content

    def raise_for_status(self):
        pass


class FakeHttpx:
    """Counts GETs so an accidental re-download shows up as a number."""

    def __init__(self, content):
        self.content = content
        self.gets = 0

    def Client(self, **kw):
        outer = self

        class C:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def get(self, url):
                outer.gets += 1
                return FakeResp(outer.content)

        return C()


class FakeStorage:
    def __init__(self, log):
        self.log = log

    def from_(self, bucket):
        return self

    def upload(self, path, data, opts=None):
        self.log.append((path, bytes(data)))

    def get_public_url(self, path):
        return f"https://example.invalid/{path}"


class FakeSupabase:
    def __init__(self):
        self.uploads = []
        self.storage = FakeStorage(self.uploads)


SRC = a_photo(2400, 1800)

# ── 1. the BYTES are what the old path uploaded ─────────────────────────────
# The composite is built from these. Anything else here moves every render.
fake_http = FakeHttpx(SRC)
fake_db = FakeSupabase()
real_http, real_db = rs.httpx, database.supabase
rs.httpx, database.supabase = fake_http, fake_db
try:
    new_bytes = rs.prepare_photo("https://example.invalid/house.jpg")
    gets_for_new = fake_http.gets
    uploads_for_new = len(fake_db.uploads)

    fake_http.gets = 0
    fake_db.uploads.clear()
    old_url, old_mask_url = rs.prepare_and_mask(
        "https://example.invalid/house.jpg", 0.1, 0.2, 0.8, 0.9
    )
    old_uploads = list(fake_db.uploads)
finally:
    rs.httpx, database.supabase = real_http, real_db

old_photo = [d for p, d in old_uploads if p.startswith("house-photos/")]
assert len(old_photo) == 1, f"expected one photo upload from the old path, got {len(old_photo)}"
assert new_bytes == old_photo[0], (
    "prepare_photo's bytes differ from what prepare_and_mask uploaded -- "
    "the composite, the camera solve and the structure mask would all move"
)

# ── 2. it uploads NOTHING and fetches ONCE ──────────────────────────────────
assert uploads_for_new == 0, (
    f"prepare_photo uploaded {uploads_for_new} object(s); the whole point is that it uploads none"
)
assert gets_for_new == 1, f"prepare_photo made {gets_for_new} GETs, expected exactly 1"

# ...and the old path is what it is being compared against: two uploads.
assert len(old_uploads) == 2, (
    f"prepare_and_mask should still upload the photo AND the mask, got {len(old_uploads)}"
)
assert old_mask_url, "the fallback branch still needs a mask URL"

# ── 3. a small photo is passed through, not upscaled ────────────────────────
small = a_photo(320, 240)
fake_http2 = FakeHttpx(small)
rs.httpx = fake_http2
try:
    out = rs.prepare_photo("https://example.invalid/small.jpg")
finally:
    rs.httpx = real_http
assert Image.open(io.BytesIO(out)).size == (320, 240), "a small photo must not be resized"

# ── 4. STRUCTURAL: no caller re-downloads a resized URL ─────────────────────
# That pattern IS the waste this removed, and it reads as perfectly normal code,
# so it would come back without this. The one surviving prepare_and_mask call is
# the bounding-box fallback, which wants the MASK url and no photo bytes.
TASKS = io.open(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "tasks.py"),
    encoding="utf8",
).read()
for m in re.finditer(r"prepare_and_mask\(", TASKS):
    head = TASKS.rfind("\n", 0, m.start())
    line = TASKS[head : TASKS.index("\n", m.start())]
    assert "_, mask_url" in line, (
        f"a prepare_and_mask caller wants the photo again:{line}\n"
        "use prepare_photo -- prepare_and_mask exists only for the bbox mask"
    )
assert "prepare_photo(" in TASKS, "nothing calls prepare_photo any more"
assert not re.search(r"client\.get\(resized", TASKS), (
    "a caller is downloading the resized photo back from storage again"
)

print(
    f"prepare_photo: byte-identical to the old upload ({len(new_bytes)}b), "
    f"0 uploads and 1 fetch against the old path's 2 uploads and 2 fetches, "
    f"and no caller re-downloads it"
)
