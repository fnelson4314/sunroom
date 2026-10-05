"""Upload the labeled example photos to the PRIVATE `gallery` bucket.

    ./venv/Scripts/python.exe tools/gallery_upload.py

Reads C:/Users/fnels/sunroom-gallery/gallery.json (tools/gallery_merge.py).
Only USABLE photos go up: a photo that can never be shown is storage spent on
nothing. Each one becomes
    gallery/full/<id>.webp    1280px, q80   (~160KB)
    gallery/thumb/<id>.webp    400px, q75   (~17KB)
and a gallery_photos row with its tags. WebP at 1280 was measured at 190MB for
1155 photos against 451MB for the 1600px JPEGs, on a free plan with ~350MB of
room (2026-10-04). iPad Safari has read WebP since iPadOS 14.

Resumable: ids already in OUT/uploaded.txt are skipped. A row's `reviewed` and
`hidden` are never overwritten, so re-running after an admin corrected a photo
keeps the correction.
"""
import io
import json
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.database import supabase  # noqa: E402

GAL = Path("C:/Users/fnels/sunroom-gallery")
BUCKET = "gallery"


def webp(path: Path, edge: int, q: int) -> bytes:
    with Image.open(path) as im:
        im = im.convert("RGB")
        im.thumbnail((edge, edge), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, "WEBP", quality=q, method=6)
        return buf.getvalue()


def main() -> None:
    gallery = json.loads((GAL / "gallery.json").read_text(encoding="utf-8"))
    usable = {i: t for i, t in gallery.items() if t.get("usable") == "yes"}
    done_path = GAL / "uploaded.txt"
    done = set(done_path.read_text().split()) if done_path.exists() else set()
    existing = {r["id"]: r for r in supabase.table("gallery_photos")
                .select("id, reviewed").execute().data}
    store = supabase.storage.from_(BUCKET)
    opts = {"content-type": "image/webp", "upsert": "true", "cache-control": "31536000"}

    todo = [i for i in usable if i not in done]
    print(f"usable {len(usable)}  already uploaded {len(done)}  to do {len(todo)}")
    sent = 0
    with done_path.open("a") as log:
        for n, pid in enumerate(todo, 1):
            src = GAL / "full" / f"{pid}.jpg"
            store.upload(f"full/{pid}.webp", webp(src, 1280, 80), opts)
            store.upload(f"thumb/{pid}.webp", webp(src, 400, 75), opts)
            tags = {k: v for k, v in usable[pid].items() if k not in ("reviewed",)}
            row = {"id": pid, "tags": tags}
            # A person's review is never undone by a re-run of the pipeline.
            if not existing.get(pid, {}).get("reviewed"):
                row["reviewed"] = bool(usable[pid].get("reviewed"))
                supabase.table("gallery_photos").upsert(row).execute()
            log.write(pid + "\n")
            log.flush()
            sent += 1
            if n % 50 == 0:
                print(f"  {n}/{len(todo)}")
    print(f"uploaded {sent}")


if __name__ == "__main__":
    main()
