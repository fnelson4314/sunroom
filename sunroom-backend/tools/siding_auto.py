"""Can the app pick the house's siding colour by itself? Free, no AI.

    python tools/siding_auto.py [--limit N]

Step 1 of the auto siding match (user, 2026-11-06): the rep ticks "house has
siding", the app picks the colour. This samples the HOUSE WALL right beside
the room, on the room's own plane, between the ground and the eave line:
never inside the rep's points (the patio the room covers) and never above the
top points (soffit, roof). The first four capture points sit on the house on
every shape, so a homography from the unit square onto them reaches the wall
just past either end exactly, in perspective.

For each side it takes the NARROWEST strip that gives a clean colour (the
siding that "connects" to the room), then the side with the cleaner sample,
then shade-corrects it against the white trim nearby (same rule as a tap).

Writes tools/siding_output/siding_auto.html (gitignored: customer photos).
Sessions where a rep picked a colour are scored against that pick.
"""
import io
import json
import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import supabase  # noqa: E402
from tools.siding_sample import (  # noqa: E402
    OUT, dominant, find_trim, nearest_name, shade_correct, to_lab,
)

CACHE = OUT / "photo_cache"
SIZE = 900  # siding_sample's scale, so find_trim's radius means the same


def homography(quad):
    """3x3 H mapping the unit square (TL,TR,BR,BL) onto `quad`."""
    src = [(0, 0), (1, 0), (1, 1), (0, 1)]
    A = []
    for (u, v), (x, y) in zip(src, quad):
        A.append([u, v, 1, 0, 0, 0, -x * u, -x * v, -x])
        A.append([0, 0, 0, u, v, 1, -y * u, -y * v, -y])
    return np.linalg.svd(np.array(A, float))[2][-1].reshape(3, 3)


def warp(H, uv):
    p = H @ np.array([uv[0], uv[1], 1.0])
    return p[:2] / p[2]


def strip(H, u0, u1, v0=0.15, v1=0.85):
    return np.array([warp(H, (u0, v0)), warp(H, (u1, v0)),
                     warp(H, (u1, v1)), warp(H, (u0, v1))])


def above_trace(trace, x0, x1, d0, d1):
    """A band d0..d1 pixels ABOVE the traced roofline, between x0 and x1."""
    t = trace[np.argsort(trace[:, 0])]
    xs = np.linspace(x0, x1, 12)
    ys = np.interp(xs, t[:, 0], t[:, 1])
    return np.vstack([np.c_[xs, ys - d1], np.c_[xs[::-1], ys[::-1] - d0]])


def trace_cands(arr, quad, trace):
    """Under an existing roof, the existing SOLID GABLE or WING sits just above
    the traced roofline and is often the house's own siding in the open
    (user, 2026-11-06). Middle of the trace for a gable (tall there), its
    thirds for wings (a thinner band: a wing narrows towards its tip)."""
    h = (np.linalg.norm(quad[3] - quad[0]) + np.linalg.norm(quad[2] - quad[1])) / 2
    xa, xb = trace[:, 0].min(), trace[:, 0].max()
    span = xb - xa
    out = []
    # Just above the trace is the existing BEAM or fascia (white trim), so the
    # band starts above it; the gable is tall in the middle, a wing is not.
    # All three, whatever the design's existing-roof shape says: on d1ad538b
    # the shape is "gable" and the clean siding is over the trace's left third.
    for f0, f1, d0, d1 in ((0.35, 0.65, 0.10, 0.30), (0.08, 0.3, 0.08, 0.20),
                           (0.7, 0.92, 0.08, 0.20)):
        poly = above_trace(trace, xa + f0 * span, xa + f1 * span, d0 * h, d1 * h)
        poly = np.clip(poly, 0, [arr.shape[1] - 1, arr.shape[0] - 1])
        d = dominant(arr, poly)
        if d is None:
            continue
        rgb, agree, total = d
        L = to_lab(rgb[None])[0][0]
        # Not trim, soffit or a white beam (too light), not shingles (too dark).
        if agree >= 200 and agree / total >= 0.45 and 25 < L < 85:
            out.append((rgb, None, poly, agree / total, L))
    return out


def pick(img, quad, trace=None):
    """(rgb_raw, rgb_corrected, strip, coverage) or None."""
    arr = np.asarray(img, float)
    H = homography(quad)
    cands = []
    for side in (-1, 1):
        for width in (0.12, 0.25, 0.4):
            u0, u1 = ((-width, -0.02) if side < 0 else (1.02, 1 + width))
            poly = strip(H, u0, u1)
            # Off the photo: nothing to sample on this side.
            inside = ((poly[:, 0] > 0) & (poly[:, 0] < img.width)
                      & (poly[:, 1] > 0) & (poly[:, 1] < img.height))
            if inside.sum() < 2:
                break
            poly = np.clip(poly, 0, [img.width - 1, img.height - 1])
            d = dominant(arr, poly)
            if d is None:
                continue
            rgb, agree, total = d
            cov = agree / total
            if agree >= 300 and cov >= 0.35:
                cands.append((rgb, None, poly, cov, to_lab(rgb[None])[0][0]))
                break  # the narrowest clean strip on this side
    # No good house wall beside the room (nothing clean, or only deep shade):
    # fall back to the existing gable / wing above the trace, if there is one.
    # Only when there is NO usable wall strip: a cluttered one still beats a
    # porch gable of painted trim (22dbf9a1, a navy house, read tan).
    messy = not cands
    dark = bool(cands) and max(c[4] for c in cands) < 35
    if (messy or dark) and trace is not None and len(trace) >= 2:
        alt = trace_cands(arr, quad, trace)
        if dark and not messy:
            # Dark could be shade (dusk, d1ad538b) or a NAVY house: take the
            # gable only if it is near the same hue (dusk gable vs its shaded
            # wall: 8.5; a navy wall vs a white-trimmed porch gable: 46).
            ab = to_lab(max(cands, key=lambda c: c[3])[0][None])[0][1:]
            alt = [c for c in alt
                   if np.linalg.norm(to_lab(c[0][None])[0][1:] - ab) < 15]
        cands = alt or cands
    if not cands:
        return None
    # The CLEANEST side wins (a strip over a window scores low: 6724f789's
    # far end); the sunlit one only breaks a near-tie (12c9653c: the shaded
    # side of a porch read brown, the rep tapped the sunny side).
    best = max(cands, key=lambda c: c[3])
    for c in cands:
        # Clearly sunnier and still clean. 12c9653c: shaded side 0.94/L41,
        # sunny side 0.71/L60 (the rep's tap). 6724f789: the brighter side was
        # window trim, 0.60.
        if c[3] >= 0.65 and c[4] > best[4] + 8:
            best = c
    rgb, _, poly, cov, _ = best
    cx, cy = poly.mean(0)
    L = to_lab(rgb[None])[0][0]
    trim = find_trim(arr, int(cx), int(cy), L + 8, radius=160)
    corrected = shade_correct(rgb, trim[0]) if trim else rgb
    return rgb, corrected, poly, cov


def de(a, b):
    return float(np.linalg.norm(to_lab(np.array([a], float))[0]
                                - to_lab(np.array([b], float))[0]))


def hexs(rgb):
    return "#%02X%02X%02X" % tuple(int(round(v)) for v in np.clip(rgb, 0, 255))


def photo(row):
    CACHE.mkdir(parents=True, exist_ok=True)
    f = CACHE / f"{row['id']}.jpg"
    if not f.exists():
        data = urllib.request.urlopen(row["house_photo_url"], timeout=60).read()
        # Points are placed on the UPRIGHT photo; Pillow ignores EXIF rotation.
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
        im.thumbnail((SIZE, SIZE))
        im.save(f, "JPEG", quality=92)
    return Image.open(f).convert("RGB")


def main():
    limit = int(sys.argv[sys.argv.index("--limit") + 1]) if "--limit" in sys.argv else 10_000
    rows = (supabase.table("configurations")
            .select("id,customer_name,house_photo_url,draft_state,checkpoints")
            .not_.is_("house_photo_url", "null")
            .order("updated_at", desc=True).limit(limit).execute().data)
    cards, scores = [], []
    for row in rows:
        ds = row.get("draft_state") or {}
        try:
            wc = json.loads((ds.get("_meta") or {}).get("wall_corners") or "{}")
        except Exception:
            continue
        pts = wc.get("_6pt") or wc.get("_5pt") or wc.get("B")
        if not pts or len(pts) < 4 or ds.get("roofStyle") == "roof_only":
            continue
        rep = (ds.get("sidingMatch") or {}).get("hex")
        for cp in row.get("checkpoints") or []:
            rep = rep or ((cp.get("draft_state") or {}).get("sidingMatch") or {}).get("hex")
        try:
            img = photo(row)
        except Exception as e:
            print("skip", row["id"][:8], e)
            continue
        quad = np.array(pts[:4], float) * [img.width, img.height]
        tr = wc.get("_roofline")
        trace = np.array(tr, float) * [img.width, img.height] if tr else None
        res = pick(img, quad, trace)
        d = None
        if res and rep:
            d = de(res[1], [int(rep[i:i + 2], 16) for i in (1, 3, 5)])
            scores.append((row["id"][:8], d))
        cards.append(card(row, img, quad, res, rep, d))
        print(row["id"][:8], hexs(res[1]) if res else "none", rep or "", f"dE {d:.1f}" if d is not None else "")
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "siding_auto.html").write_text(
        "<html><body style='font-family:sans-serif;background:#eee'>"
        f"<h2>Auto siding pick: {len(cards)} sessions, "
        f"{sum(1 for c in cards if 'none' not in c[:60])} picked</h2>"
        + "".join(c for c in cards) + "</body></html>", encoding="utf-8")
    for sid, d in scores:
        print(f"vs rep pick {sid}: dE {d:.1f}")
    print("wrote", OUT / "siding_auto.html")


def card(row, img, quad, res, rep, d):
    im = img.copy()
    dr = ImageDraw.Draw(im)
    dr.polygon([tuple(p) for p in quad], outline=(255, 255, 255), width=3)
    if res:
        dr.polygon([tuple(p) for p in res[2]], outline=(255, 0, 255), width=4)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=80)
    import base64
    src = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    sw = lambda h, t: (f"<div style='display:inline-block;margin:4px;text-align:center'>"
                       f"<div style='width:90px;height:60px;background:{h};border:1px solid #888'></div>"
                       f"<small>{t}<br>{h}</small></div>")
    body = (sw(hexs(res[0]), "auto raw") + sw(hexs(res[1]), "auto: " + nearest_name(res[1]).split(" (")[0])
            if res else "<b>none</b>")
    if rep:
        body += sw(rep, "rep pick") + (f"<b> dE {d:.1f}</b>" if d is not None else "")
    return (f"<div style='display:inline-block;width:460px;vertical-align:top;margin:6px;"
            f"background:#fff;padding:6px'><small>{row['id'][:8]} {row.get('customer_name') or ''}</small><br>"
            f"<img src='{src}' style='width:448px'><br>{body}</div>")


if __name__ == "__main__":
    main()
