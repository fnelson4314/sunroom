"""Delete everything in the `renders` bucket that no ACTIVE session uses.

    ./venv/Scripts/python.exe tools/prune_renders.py            # dry run (default)
    ./venv/Scripts/python.exe tools/prune_renders.py --apply    # actually delete

Active = a configurations row that is not archived (user, 2026-10-03: "literally
only keep anything relevant to sessions that we currently have active").

KEPT:
  - any object whose path appears anywhere in an active row (photo, render_url,
    render_urls, checkpoints, draft_state...). A text match, so a column added
    later is covered without touching this file.
  - debug-composites/* from an active session's own generations. Nothing on a
    row names them (they are uuid-named and only logged), so they are matched
    by TIME: uploaded within 8 minutes before, or 1 minute after, one of that
    row's checkpoint timestamps.
  - anything uploaded in the last hour: a rep mid-appointment can have a photo
    in the bucket that is not on a row yet.
Everything else is deleted. Irreversible; run the dry run first and read it.
"""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.database import supabase  # noqa: E402

BUCKET = "renders"
APPLY = "--apply" in sys.argv


def ts(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def all_objects() -> list:
    out, folders = [], [""]
    while folders:
        prefix = folders.pop()
        offset = 0
        while True:
            page = supabase.storage.from_(BUCKET).list(prefix, {"limit": 1000, "offset": offset})
            for o in page:
                path = f"{prefix}/{o['name']}" if prefix else o["name"]
                if o.get("id") is None:  # a folder
                    folders.append(path)
                else:
                    out.append({"name": path, "size": (o.get("metadata") or {}).get("size", 0),
                                "created": ts(o["created_at"])})
            if len(page) < 1000:
                break
            offset += 1000
    return out


def active_rows() -> list:
    rows, start = [], 0
    while True:
        page = (supabase.table("configurations").select("*")
                .range(start, start + 199).execute().data)
        rows += [r for r in page if not r.get("archived")]
        if len(page) < 200:
            return rows
        start += 200


def main() -> None:
    objs = all_objects()
    rows = active_rows()
    text = "\n".join(json.dumps(r, default=str) for r in rows)
    times = [ts(cp["created_at"]) for r in rows for cp in (r.get("checkpoints") or [])
             if isinstance(cp, dict) and cp.get("created_at")]
    recent = datetime.now(timezone.utc) - timedelta(hours=1)

    def keep(o) -> str | None:
        if o["name"] in text:
            return "referenced"
        if o["created"] > recent:
            return "last hour"
        if o["name"].startswith("debug-composites/") and any(
                t - timedelta(minutes=8) <= o["created"] <= t + timedelta(minutes=1) for t in times):
            return "active generation"
        return None

    kept, doomed = {}, []
    for o in objs:
        why = keep(o)
        if why:
            kept[why] = kept.get(why, 0) + 1
        else:
            doomed.append(o)

    def mb(n):
        return f"{n / 1e6:,.0f}MB"
    print(f"active sessions: {len(rows)}   objects: {len(objs)} ({mb(sum(o['size'] for o in objs))})")
    print(f"keep: {len(objs) - len(doomed)}  {kept}")
    print(f"delete: {len(doomed)} ({mb(sum(o['size'] for o in doomed))})")
    by = {}
    for o in doomed:
        k = o["name"].split("/")[0]
        n, s = by.get(k, (0, 0))
        by[k] = (n + 1, s + o["size"])
    for k, (n, s) in sorted(by.items(), key=lambda x: -x[1][1]):
        print(f"   {k:20} {n:5d}  {mb(s)}")
    if not APPLY:
        print("\nDry run. Nothing deleted. Re-run with --apply to delete the above.")
        return
    names = [o["name"] for o in doomed]
    for i in range(0, len(names), 100):
        supabase.storage.from_(BUCKET).remove(names[i:i + 100])
        print(f"deleted {min(i + 100, len(names))}/{len(names)}")


if __name__ == "__main__":
    main()
