"""Measure how much of the DRAWN kneewall each AI render actually kept.

    python measure_kneewall.py            # every eligible saved session
    python measure_kneewall.py <sid> ...  # specific ones

Free: the composite is rendered locally and the render is already in storage.
No AI credits.

WHY THIS EXISTS. The kneewall-height problem has been argued about by eye for
weeks, and CLAUDE.md's own colour-probe note says eyeballing a JPEG failed
repeatedly while a measurement answered in one pass. Every fix attempt from here
(model swap, input_fidelity, prompt clause, composite change) has to be scored
against a number, on the same sessions, or we are just moving a distribution we
cannot see.

METHOD. The DRAWN band is taken from the renderer's own masks, not from
luminance: `mask` is the structure and `glassMask` is its glazing, so
`mask AND NOT glass`, below the lowest glass pixel in a column, IS the solid
skirt. Exact, no thresholds, no guessing which bright thing is the kneewall (a
luminance scan picked the house siding and the patio about as often).

The RENDER has no mask, so there the band is found by luminance inside a window
around where it was drawn - the AI keeps the structure in place, that being the
whole point of the composite. Images may differ in size; everything is scaled.

Reported number is RETENTION: rendered band height / drawn band height, as a
percentage, averaged over the sampled columns. 100% = the render honoured the
kneewall. The failure we are chasing lands around 35-40%.
"""
import base64
import io
import statistics
import sys

import httpx
from PIL import Image

# app/ lives one level up now that this file is in tests/ (or tools/).
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import supabase
from comp_harness import render_composite

BRIGHT = 190  # composite only: a lit synthetic skirt sits well above this
DARK = 130  # the cap rail and bottom rail sit well below it


def _adaptive(col: list[int], y0: int, y1: int) -> int:
    """Threshold for the RENDER, which is photographic, not synthetic.

    A fixed 190 is right for the composite and wrong for the render: the same
    band comes back around luma 170 under real lighting, so a fixed cut scored a
    perfectly visible (if short) skirt as 0% retained. Take the window's own
    contrast instead and cut at 60% of it.
    """
    win = col[max(0, y0) : min(len(col), y1)]
    if not win:
        return BRIGHT
    lo, hi = min(win), max(win)
    return lo + int(0.6 * (hi - lo)) if hi - lo > 25 else hi + 1


def _mask(meta: dict, key: str) -> Image.Image:
    """The renderer hands masks back as data-URL PNGs."""
    return Image.open(
        io.BytesIO(base64.b64decode(meta[key].split(",")[-1]))
    ).convert("L")


def _luma_col(im: Image.Image, x: int) -> list[int]:
    px = im.load()
    return [sum(px[x, y]) // 3 for y in range(im.height)]


def _band_run(
    col: list[int], y0: int, y1: int, thresh: int = BRIGHT
) -> tuple[int, int] | None:
    """Longest run of bright pixels inside [y0, y1). Returns (top, bottom)."""
    best = cur = None
    for y in range(max(0, y0), min(len(col), y1)):
        if col[y] >= thresh:
            cur = (cur[0], y) if cur else (y, y)
            if best is None or (cur[1] - cur[0]) > (best[1] - best[0]):
                best = cur
        else:
            cur = None
    return best


def measure(session_id: str) -> dict | None:
    row = (
        supabase.table("configurations")
        .select("id,render_urls,render_url,draft_state")
        .eq("id", session_id)
        .execute()
        .data[0]
    )
    urls = row.get("render_urls") or (
        [row["render_url"]] if row.get("render_url") else []
    )
    if not urls:
        return None

    ds = row.get("draft_state") or {}
    if (ds.get("selectedProductLine") or {}).get("wall_system") == "2_inch":
        return None  # screen rooms carry a structure-wide kneewall, different shape
    walls = ds.get("walls") or []
    has_solid = any(
        (m or {}).get("kneewall") == "solid"
        for w in walls
        for m in (w.get("unitMaterials") or [])
    )
    if not has_solid:
        return None

    comp_bytes, meta = render_composite(session_id)
    rend_bytes = httpx.get(urls[0], timeout=120).content
    return score(comp_bytes, meta, rend_bytes, session_id)


def score(
    comp_bytes: bytes, meta: dict, rend_bytes: bytes, label: str = ""
) -> dict | None:
    """Retention of one render against the composite it came from.

    Split out so the A/B harness can score a render it just made without going
    through the database - same code, same numbers, no second implementation to
    drift (the lesson from the gable pane count).
    """
    comp = Image.open(io.BytesIO(comp_bytes)).convert("RGB")
    struct = _mask(meta, "mask")
    glass = _mask(meta, "glassMask")
    rend = Image.open(io.BytesIO(rend_bytes)).convert("RGB")
    scale = rend.width / comp.width

    sp, gp = struct.load(), glass.load()
    W, H = struct.size
    ratios, drawn_frac = [], []
    for x in range(0, W, max(1, W // 160)):
        ys = [y for y in range(H) if sp[x, y] > 127]
        gy = [y for y in range(H) if gp[x, y] > 127]
        if len(ys) < 20 or not gy:
            continue
        # The skirt is the solid run below the lowest glass in this column.
        bot = max(ys)
        band = [y for y in range(max(gy) + 1, bot + 1) if sp[x, y] > 127]
        if len(band) < 6:
            continue
        top = min(band)

        rx = min(rend.width - 1, int(x * scale))
        rcol = _luma_col(rend, rx)
        ry0 = int((top - (bot - top)) * scale)
        ry1 = int((bot + (bot - top) * 0.6) * scale)
        got = _band_run(rcol, ry0, ry1, _adaptive(rcol, ry0, ry1))
        ratios.append(0.0 if not got else ((got[1] - got[0]) / scale) / (bot - top))
        drawn_frac.append((bot - top) / (bot - min(ys)))

    if len(ratios) < 8:
        return None
    return {
        "id": label,
        "columns": len(ratios),
        "retention": statistics.median(ratios),
        "worst": min(ratios),
        "drawn_frac": statistics.median(drawn_frac),
        "kept_frac": statistics.median(drawn_frac) * statistics.median(ratios),
    }


def main(argv: list[str]) -> None:
    if argv:
        ids = argv
    else:
        ids = [
            r["id"]
            for r in supabase.table("configurations")
            .select("id")
            .order("updated_at", desc=True)
            .limit(60)
            .execute()
            .data
        ]

    rows = []
    for sid in ids:
        try:
            m = measure(sid)
        except Exception as e:  # a session with no photo / bad pts is not a result
            print(f"{sid[:8]}  skipped ({type(e).__name__})")
            continue
        if not m:
            continue
        rows.append(m)
        flag = "  <-- COLLAPSED" if m["retention"] < 0.7 else ""
        print(
            f"{m['id'][:8]}  retained {m['retention']*100:5.1f}%"
            f"  | drawn {m['drawn_frac']*100:4.1f}% of wall -> rendered"
            f" {m['kept_frac']*100:4.1f}%{flag}"
        )

    if not rows:
        print("no measurable sessions")
        return
    med = statistics.median(r["retention"] for r in rows)
    bad = [r for r in rows if r["retention"] < 0.7]
    print(
        f"\n--- {len(rows)} renders measured | median retention {med*100:.1f}%"
        f" | {len(bad)} of {len(rows)} lost more than 30%"
    )


if __name__ == "__main__":
    main(sys.argv[1:])
