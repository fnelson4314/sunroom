"""
REPLAY EVERY REAL SESSION before a renderer change ships (2026-11-03).

The one-off bugs reps keep finding share one cause: a rule was checked against
one or two sessions, then a rep shot a photo from an angle nobody had tried.
This runs every saved capture through the REAL camera solve and roofline trace
(server.js solveScene, no browser, no credits) and flags what should never
happen. Free, ~1 minute after the first run (payloads are cached).

  python tools/replay_check.py              check every session, compare to baseline
  python tools/replay_check.py --save       ...and make this run the new baseline
  python tools/replay_check.py --ids a,b    only these sessions (prefix ok)
  python tools/replay_check.py --render DIR also render each composite (needs the
                                            local renderer on :3001) into DIR
  python tools/replay_check.py --diff A B   page of composites that changed
                                            between two --render folders

Flags (each one is a real bug this project has shipped):
  ERROR    the solve threw (a render would 502)
  FIT      mean reprojection error over 8px: the drawn room misses the points
  STRETCH  auto-fit changed the typed footprint by >30% (d1ad538b: 19 -> 38 ft)
  fov      (note, lower case) the lens solved outside a phone's range
  DIP      the under-existing clip line drops below its neighbours (d1ad538b)
  CORNERS  a 3-wall under-existing trace with no front corners found

Output goes in tools/replay_output/ (gitignored: it holds customer photos).
"""

import argparse
import base64
import io
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from tools.comp_harness import build_payload, render_composite  # noqa: E402
from app.database import supabase  # noqa: E402

OUT = ROOT / "tools" / "replay_output"
CACHE = OUT / "cache"
BASELINE = OUT / "baseline.json"


def sessions(ids):
    rows = (
        supabase.table("configurations")
        .select("id,updated_at,customer_name,draft_state->_meta->>wall_corners")
        .order("updated_at", desc=True)
        .limit(1000)
        .execute()
        .data
    )
    rows = [r for r in rows if r.get("wall_corners") and r["wall_corners"] != "{}"]
    if ids:
        rows = [r for r in rows if any(r["id"].startswith(i) for i in ids)]
    return rows


def payload_for(row):
    """build_payload downloads the photo; cache by updated_at so a re-run only
    fetches sessions that changed. The solve needs the photo's size and its
    upright edges (photo_plumb.js reads them at 640 wide), so a small copy."""
    CACHE.mkdir(parents=True, exist_ok=True)
    f = CACHE / f"{row['id']}.json"
    if f.exists():
        c = json.loads(f.read_text())
        if c.get("updated_at") == row["updated_at"] and c["payload"].get("photoBase64"):
            return c["payload"]
    p, _ = build_payload(row["id"])
    from PIL import Image

    im = Image.open(io.BytesIO(base64.b64decode(p["photoBase64"]))).convert("L")
    im.thumbnail((640, 4000), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=95)
    p["photoBase64"] = base64.b64encode(buf.getvalue()).decode()
    f.write_text(json.dumps({"updated_at": row["updated_at"], "payload": p}))
    return p


def dips(clip, tol=0.012):
    """Interior clip points lying BELOW the chord of their neighbours (image y
    grows downward). A traced eave or gable only ever rises between points."""
    out = []
    for i in range(1, len(clip) - 1):
        (x0, y0), (x, y), (x1, y1) = clip[i - 1], clip[i], clip[i + 1]
        if x1 == x0:
            continue
        chord = y0 + (y1 - y0) * (x - x0) / (x1 - x0)
        if y - chord > tol:
            out.append(round(y - chord, 3))
    return out


def flags_for(r):
    if r.get("error"):
        return ["ERROR " + r["error"][:80]]
    f = []
    if (r.get("reprojErr") or 0) > 8:
        f.append(f"FIT {r['reprojErr']:.1f}px")
    s = r.get("stretch")
    if s:
        ratios = [t / max(a, 0.1) for a, t in zip(s["from"], s["to"])]
        if max(ratios) > 1.3 or min(ratios) < 0.77:
            f.append(f"STRETCH {s['from'][0]}x{s['from'][1]} -> {s['to'][0]}x{s['to'][1]}ft")
    # A note, not a flag: 25 of 107 sessions solve under 40 deg (a long lens a
    # phone does not have). It is a capture-quality signal, too common to act on.
    fov = r.get("fovY") or 0
    if fov <= 40.5 or fov >= 79.5:
        f.append(f"fov {fov:.1f}")
    if r.get("underExisting") and r.get("clip"):
        d = dips(r["clip"])
        if d:
            f.append(f"DIP {max(d)}")
    if r.get("underExisting") and r.get("threeWall") and any(
        "front corners not found" in l for l in r.get("lines", [])
    ):
        f.append("CORNERS")
    return f


def run(args):
    rows = sessions(args.ids)
    print(f"{len(rows)} sessions with a capture")
    payloads = {}
    for i, row in enumerate(rows, 1):
        try:
            payloads[row["id"]] = payload_for(row)
        except Exception as e:  # a row with a dead photo url is a finding too
            print(f"  skip {row['id'][:8]}: {e}")
        if i % 25 == 0:
            print(f"  payloads {i}/{len(rows)}")
    OUT.mkdir(parents=True, exist_ok=True)
    pin, rout = OUT / "payloads.json", OUT / "results.json"
    pin.write_text(json.dumps(payloads))
    subprocess.run(
        ["node", str(ROOT / "tools" / "replay_check" / "solve.js"), str(pin), str(rout)],
        check=True, cwd=ROOT / "sunroom-3d",
    )
    results = json.loads(rout.read_text())
    base = json.loads(BASELINE.read_text()) if BASELINE.exists() else {}
    names = {r["id"]: (r.get("customer_name") or "")[:20] for r in rows}

    now, worse = {}, []
    for sid, r in results.items():
        fl = flags_for(r)
        now[sid] = {"flags": [x.split()[0] for x in fl], "reprojErr": r.get("reprojErr"), "clip": r.get("clip")}
        b = base.get(sid)
        if b:
            new = set(now[sid]["flags"]) - set(b["flags"])
            moved = (r.get("reprojErr") or 0) - (b.get("reprojErr") or 0)
            if new or moved > 1 or (b.get("clip") != r.get("clip")):
                worse.append((sid, sorted(new), round(moved, 1), b.get("clip") != r.get("clip")))
        if fl:
            print(f"  {sid[:8]} {names.get(sid, ''):20} " + " | ".join(fl))

    flagged = sum(1 for v in now.values() if any(x.isupper() for x in v["flags"]))
    print(f"\n{flagged} of {len(now)} sessions flagged")
    if base:
        print(f"{len(worse)} changed since the baseline:")
        for sid, new, moved, clip in worse:
            print(f"  {sid[:8]} new={new or '-'} err{moved:+}px clip_changed={clip}")
    if args.save:
        BASELINE.write_text(json.dumps(now))
        print(f"baseline saved ({len(now)} sessions)")
    if args.render:
        d = Path(args.render)
        d.mkdir(parents=True, exist_ok=True)
        for sid in payloads:
            try:
                jpg, _ = render_composite(sid)
                (d / f"{sid}.jpg").write_bytes(jpg)
            except Exception as e:
                print(f"  render {sid[:8]} failed: {e}")
        print(f"composites in {d}")


def diff(a, b):
    """Side-by-side page of composites that changed between two runs."""
    from PIL import Image, ImageChops, ImageStat

    a, b = Path(a), Path(b)
    rows = []
    for fa in sorted(a.glob("*.jpg")):
        fb = b / fa.name
        if not fb.exists():
            continue
        ia, ib = Image.open(fa).convert("L"), Image.open(fb).convert("L")
        if ia.size != ib.size:
            score = 999.0
        else:
            score = ImageStat.Stat(ImageChops.difference(ia, ib)).mean[0]
        if score > 0.5:
            rows.append((score, fa, fb))
    rows.sort(reverse=True)

    def uri(p):
        im = Image.open(p)
        im.thumbnail((700, 700))
        buf = io.BytesIO()
        im.convert("RGB").save(buf, "JPEG", quality=80)
        return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()

    html = ["<html><body style='font-family:sans-serif'>",
            f"<h2>{len(rows)} composites changed</h2>"]
    for score, fa, fb in rows:
        html.append(f"<h3>{fa.stem[:8]} (mean diff {score:.1f})</h3>"
                    f"<img src='{uri(fa)}' width=600> <img src='{uri(fb)}' width=600>")
    page = OUT / "diff.html"
    page.write_text("\n".join(html), encoding="utf-8")
    print(f"{len(rows)} changed -> {page}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--save", action="store_true")
    ap.add_argument("--ids", type=lambda s: s.split(","), default=None)
    ap.add_argument("--render")
    ap.add_argument("--diff", nargs=2)
    a = ap.parse_args()
    if a.diff:
        diff(*a.diff)
    else:
        run(a)
