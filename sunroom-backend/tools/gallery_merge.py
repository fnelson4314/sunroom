"""Merge the labeling run into ONE file the upload step reads. Free, local.

    ./venv/Scripts/python.exe tools/gallery_merge.py [calibration-results.json]

Writes C:/Users/fnels/sunroom-gallery/gallery.json: {id: tags}. Per photo, in
order of authority (later wins):
  1. the agent's labels (labels_full/*.jsonl)
  2. the folder fact (apply_folder): a photo FILED as UE is under_existing
  3. the reviewer's calibration answers, where a human actually looked
Photos from excluded folders (competitor, personal) never reach the output,
even if a stale label line exists for them.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from gallery_calibrate import GAL, TAGS, apply_folder, hints  # noqa: E402

KEYS = [t["key"] for t in TAGS]
VALID = {t["key"]: set(t["values"]) for t in TAGS}
EXCLUDED_FOLDERS = {"xJOYCEx", "jethoverboard"}


def main() -> None:
    folder = {}
    for line in (GAL / "manifest.jsonl").read_text(encoding="utf-8").splitlines():
        m = json.loads(line)
        folder.setdefault(m["id"], m["folder"])
    unique = set(json.loads((GAL / "unique.json").read_text()))
    h = hints()

    out, bad = {}, 0
    for f in sorted((GAL / "labels_full").glob("*.jsonl")):
        for line in f.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            r = json.loads(line)
            i = r["id"]
            if i not in unique or folder.get(i) in EXCLUDED_FOLDERS:
                continue
            r = apply_folder(r, h.get(i))
            tags = {}
            for k in KEYS:
                v = str(r.get(k, "unknown"))
                if v not in VALID[k]:  # an off-rubric answer is not an answer
                    bad += 1
                    v = "unknown" if "unknown" in VALID[k] else sorted(VALID[k])[0]
                tags[k] = v
            if r.get("note"):
                tags["note"] = r["note"]
            out[i] = tags

    reviewed = 0
    if len(sys.argv) > 1:
        res = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
        for i, rv in res.items():
            if i in out and rv.get("checked"):
                out[i].update({k: v for k, v in rv["tags"].items() if k in VALID and v in VALID[k]})
                out[i]["reviewed"] = True
                reviewed += 1

    missing = unique - set(out) - {i for i in unique if folder.get(i) in EXCLUDED_FOLDERS}
    (GAL / "gallery.json").write_text(json.dumps(out, indent=0), encoding="utf-8")
    usable = sum(t["usable"] == "yes" for t in out.values())
    print(f"labeled {len(out)}  usable {usable}  reviewed {reviewed}  off-rubric values fixed {bad}")
    print(f"unique photos with NO label yet: {len(missing)}")
    for k in ("roof_style", "room_type", "kneewall", "transom", "second_story", "house_siding"):
        c = {}
        for t in out.values():
            if t["usable"] == "yes":
                c[t[k]] = c.get(t[k], 0) + 1
        print(f"  {k:14} {dict(sorted(c.items(), key=lambda x: -x[1]))}")


if __name__ == "__main__":
    main()
