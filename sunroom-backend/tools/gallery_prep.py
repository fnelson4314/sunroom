"""Prepare the example-photo gallery for labeling. Free: no network, no AI.

    ./venv/Scripts/python.exe tools/gallery_prep.py [SRC] [OUT]

SRC defaults to C:/Users/fnels/Pictures, OUT to C:/Users/fnels/sunroom-gallery.
OUT is deliberately OUTSIDE the repo: these are past customers' homes and must
never be committed.

For every image in an INCLUDED folder it writes
    OUT/full/<id>.jpg    1600px long edge, EXIF stripped (GPS = the address)
    OUT/thumb/<id>.jpg   400px long edge
and one line per source file to OUT/manifest.jsonl. Re-running skips files
already processed, so it is safe to interrupt.

Near-duplicates (dHash within DUP_BITS) are kept on disk but marked
`dup_of`, pointing at the largest copy, so labeling and upload skip them.
"""
import hashlib
import json
import sys
from pathlib import Path

from PIL import Image, ImageOps

SRC = Path(sys.argv[1] if len(sys.argv) > 1 else "C:/Users/fnels/Pictures")
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else "C:/Users/fnels/sunroom-gallery")

# Top-level folders that hold sunroom work. Everything else (family photos,
# siding/window/door jobs, screenshots, "Bad Examples") is left alone.
INCLUDE = {
    "Gable": "gable", "Studio": "studio", "Roof Only": "roof_only",
    "Screen": "screen", "aWood Screen Rooms": "screen",
    "UE": "under_existing", "UE New Style": "under_existing",
    "interior": "interior",
    "Higher End": None, "BeforeAfter sunrooms": None, "Misc": None,
    "Deck": None, "Foundation Examples": None,
    "Carolina Orchards": None, "Suncity": None, "TreeTops": None,
    "Trilogy": None, "Weinschultz": None, "regan": None,
}
# A COMPETITOR's work (user, 2026-10-03). Never prepped, and any copy of one
# of these photos saved into an included folder is dropped too (dHash match).
COMPETITOR = {"xJOYCEx"}
# Personal photos (jet hoverboard), not sunroom work. Same treatment.
PERSONAL = {"jethoverboard"}
# Sub-paths inside an included folder that are not sunroom work.
SKIP_PARTS = {"BeforeAfter Windows"}
EXTS = {".jpg", ".jpeg", ".png", ".webp"}  # HEIC: no pillow-heif, reported
FULL, THUMB, DUP_BITS = 1600, 400, 4


def dhash(img: Image.Image) -> int:
    g = img.convert("L").resize((9, 8), Image.LANCZOS)
    px = list(g.getdata())
    return sum(1 << i for i in range(64) if px[(i // 8) * 9 + i % 8] < px[(i // 8) * 9 + i % 8 + 1])


def save(img: Image.Image, edge: int, path: Path) -> None:
    im = img.copy()
    im.thumbnail((edge, edge), Image.LANCZOS)
    im.save(path, "JPEG", quality=85, optimize=True)  # no exif= -> stripped


def main() -> None:
    (OUT / "full").mkdir(parents=True, exist_ok=True)
    (OUT / "thumb").mkdir(exist_ok=True)
    man_path = OUT / "manifest.jsonl"
    done = {}
    if man_path.exists():
        for line in man_path.read_text(encoding="utf-8").splitlines():
            r = json.loads(line)
            done[r["src"]] = r

    skipped = {"heic": [], "unreadable": []}
    with man_path.open("a", encoding="utf-8") as man:
        for top, hint in INCLUDE.items():
            for f in sorted((SRC / top).rglob("*")):
                rel = f.relative_to(SRC).as_posix()
                if not f.is_file() or rel in done or SKIP_PARTS & set(f.parts):
                    continue
                ext = f.suffix.lower()
                if ext == ".heic":
                    skipped["heic"].append(rel)
                    continue
                if ext not in EXTS:
                    continue
                try:
                    raw = f.read_bytes()
                    with Image.open(f) as im:
                        img = ImageOps.exif_transpose(im).convert("RGB")
                except Exception as e:  # noqa: BLE001 - report, never stop
                    skipped["unreadable"].append(f"{rel}: {e}")
                    continue
                pid = hashlib.sha1(raw).hexdigest()[:16]
                if not (OUT / "full" / f"{pid}.jpg").exists():
                    save(img, FULL, OUT / "full" / f"{pid}.jpg")
                    save(img, THUMB, OUT / "thumb" / f"{pid}.jpg")
                r = {"id": pid, "src": rel, "folder": top, "hint": hint,
                     "w": img.width, "h": img.height, "dhash": dhash(img)}
                done[rel] = r
                man.write(json.dumps(r) + "\n")

    # Competitor photos: hash them (never saved) and drop any copy elsewhere.
    comp = []
    for top in COMPETITOR:
        for f in (SRC / top).rglob("*"):
            if f.is_file() and f.suffix.lower() in EXTS:
                try:
                    with Image.open(f) as im:
                        comp.append(dhash(ImageOps.exif_transpose(im)))
                except Exception:  # noqa: BLE001
                    pass
    banned = {r["src"] for r in done.values()
              if r["folder"] in COMPETITOR | PERSONAL
              or any(bin(r["dhash"] ^ h).count("1") <= DUP_BITS for h in comp)}
    for src in banned:
        del done[src]
    man_path.write_text("".join(json.dumps(r) + "\n" for r in done.values()), encoding="utf-8")
    print(f"competitor photos excluded: {len(comp)} (manifest rows removed: {len(banned)})")

    # Duplicates: exact (same id) and near (dHash). O(n^2) over ~2k rows is fine.
    rows = sorted(done.values(), key=lambda r: -r["w"] * r["h"])
    keep, dups = [], {}
    for r in rows:
        for k in keep:
            if r["id"] == k["id"] or bin(r["dhash"] ^ k["dhash"]).count("1") <= DUP_BITS:
                dups[r["src"]] = k["id"]
                break
        else:
            keep.append(r)
    (OUT / "dups.json").write_text(json.dumps(dups, indent=1), encoding="utf-8")
    (OUT / "unique.json").write_text(json.dumps([k["id"] for k in keep]), encoding="utf-8")

    by_folder = {}
    for k in keep:
        by_folder[k["folder"]] = by_folder.get(k["folder"], 0) + 1
    print(f"source images: {len(done)}  unique: {len(keep)}  duplicates: {len(dups)}")
    for name, n in sorted(by_folder.items(), key=lambda x: -x[1]):
        print(f"  {n:5d}  {name}")
    print(f"HEIC skipped: {len(skipped['heic'])}  unreadable: {len(skipped['unreadable'])}")
    for s in skipped["unreadable"][:20]:
        print("   ", s)


if __name__ == "__main__":
    main()
