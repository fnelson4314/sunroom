"""How far past the drawn structure did the model build? Free, no credits.

    ./venv/Scripts/python.exe tools/measure_overshoot.py            # newest run
    ./venv/Scripts/python.exe tools/measure_overshoot.py -n 4       # newest 4

"The sunroom went outside where I put my points" is a real report and it was,
until this existed, unanswerable without guessing. This turns it into four
numbers, from artifacts every generation already stores.

WHAT IT MEASURES. Every run writes a triple to the `debug-composites` bucket:
the composite that went to the model, the renderer's exact structure mask, and
the RAW model output. The composite's background IS the photo, so outside the
mask, |model - composite| is exactly how much of its own structure the model
spilled past what the renderer drew. Reported per direction, in the 64px band
that `prepare_render_mask` keeps opaque (grow_px 40 + 3 * feather_px 8) -- that
band is what the re-lock preserves, so it is where a spill actually survives to
the customer.

WHAT IT IS FOR. The ring exists to catch DRIFT: the model places members tens of
px off the composite, and with the old 3px grow those members fell outside the
mask and the re-lock replaced them with photo, which is the see-through-post bug
of 2026-09-06. The same latitude lets it invent things the composite never had.
This cannot tell those apart -- no threshold can, and CLAUDE.md records the
measurement proving it -- so read the numbers as "how much rope is being used",
not as a pass/fail.

MEASURED 2026-09-22 over four real generations: up 23.5, down 25.7, left 19.0,
right 33.2. The rightward lean is the same bias two earlier sessions measured as
posts landing 35-36px right of the drawn ones. It is NOT mainly downward, which
killed an asymmetric-dilation fix that had looked obvious.
"""
import io
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app.database import supabase  # noqa: E402

BUCKET = "renders"
FOLDER = "debug-composites"
BAND = 64  # prepare_render_mask's opaque reach: grow_px 40 + 3 * feather_px 8


def _fetch(name):
    return Image.open(io.BytesIO(supabase.storage.from_(BUCKET).download(f"{FOLDER}/{name}")))


def triples(limit):
    """Pair each composite with its mask and the model output that followed.

    The three files are uploaded under unrelated uuids, so they are matched by
    TIME: mask and composite land within a second of each other, and the model
    output about a hundred seconds later. Anything without all three -- a free
    preview, a run that failed mid-way -- is skipped rather than guessed at.
    """
    files = supabase.storage.from_(BUCKET).list(
        FOLDER, {"limit": 200, "sortBy": {"column": "created_at", "order": "desc"}}
    )
    def ts(f):
        from datetime import datetime
        return datetime.fromisoformat(f["created_at"].replace("Z", "+00:00"))
    comps = [f for f in files if f["name"].endswith(".jpg")
             and not f["name"].startswith("preview-")]
    masks = [f for f in files if f["name"].endswith(".png")
             and not f["name"].startswith("gptout-")]
    outs = [f for f in files if f["name"].startswith("gptout-")]
    found = []
    # Each model output belongs to ONE composite. Without this, two composites a
    # minute apart both matched the nearest output and the tool printed the same
    # row twice -- which looks like a real second data point and is not. Oldest
    # composite first so the earliest run claims its own output, then reversed
    # back to newest-first for display.
    used = set()
    for c in sorted(comps, key=ts):
        m = min(masks, key=lambda f: abs((ts(f) - ts(c)).total_seconds()), default=None)
        if m is None or abs((ts(m) - ts(c)).total_seconds()) > 3:
            continue
        after = [o for o in outs
                 if o["name"] not in used and 10 < (ts(o) - ts(c)).total_seconds() < 400]
        if not after:
            continue
        g = min(after, key=lambda o: (ts(o) - ts(c)).total_seconds())
        used.add(g["name"])
        found.append((c["name"], m["name"], g["name"], ts(c)))
    return list(reversed(found))[:limit]


def overshoot(comp, mask, out, band=BAND):
    """Mean |model - composite| just OUTSIDE the mask, per direction."""
    W, H = comp.size
    g = np.asarray(out.convert("RGB").resize((W, H), Image.LANCZOS), float)
    c = np.asarray(comp.convert("RGB"), float)
    m = np.asarray(mask.convert("L").resize((W, H), Image.NEAREST), float) > 127
    d = np.abs(g - c).mean(axis=2)
    res = {}
    for name in ("up", "down", "left", "right"):
        vals = []
        vertical = name in ("up", "down")
        for i in range(W if vertical else H):
            line = np.where(m[:, i] if vertical else m[i])[0]
            if len(line) == 0:
                continue
            if name == "down":
                lo, hi = line[-1] + 1, min(H, line[-1] + 1 + band)
            elif name == "up":
                lo, hi = max(0, line[0] - band), line[0]
            elif name == "right":
                lo, hi = line[-1] + 1, min(W, line[-1] + 1 + band)
            else:
                lo, hi = max(0, line[0] - band), line[0]
            if hi > lo:
                vals.append(d[lo:hi, i] if vertical else d[i, lo:hi])
        v = np.concatenate(vals) if vals else np.array([0.0])
        res[name] = (float(v.mean()), float(100 * (v > 25).mean()))
    return res


def main():
    n = 1
    if "-n" in sys.argv:
        n = int(sys.argv[sys.argv.index("-n") + 1])
    found = triples(n)
    if not found:
        print("no complete composite/mask/output triple found in", FOLDER)
        return 1
    print(f"mean |model - composite| in the {BAND}px band outside the drawn structure")
    print("(the band the re-lock keeps, so a spill here reaches the customer)")
    print()
    print("  when                       up             down           left          right")
    totals = {k: [] for k in ("up", "down", "left", "right")}
    for cn, mn, gn, when in found:
        r = overshoot(_fetch(cn), _fetch(mn), _fetch(gn))
        print("  %-24s " % when.strftime("%Y-%m-%d %H:%M") + "  ".join(
            "%5.1f (%4.1f%%)" % r[k] for k in ("up", "down", "left", "right")))
        for k in totals:
            totals[k].append(r[k][0])
    if len(found) > 1:
        print("  %-24s " % "MEAN" + "  ".join(
            "%5.1f        " % np.mean(totals[k]) for k in ("up", "down", "left", "right")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
