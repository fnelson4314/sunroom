"""Shared 3D-composite harness: build the renderer payload for a saved session.

There are now three things that talk to the renderer outside the Celery path
(`_comp_only.py`, `measure_kneewall.py`, and whatever the next experiment is),
and CLAUDE.md documents TWO separate bugs caused by a harness copying that
payload slightly wrong:

  - mountHeight is stored in INCHES in draft_state and converted to feet at the
    API boundary; a harness reading draft_state raw sent 133 FEET.
  - the FRONTEND stamps the structure-wide solid styles onto every unit as it
    builds wallDataForBackend; a harness reading raw got kneewall_solid_style
    "panel" and "proved" a white skirt for a hardieboard job.
  - repaintMode must be the LIVE FLUX_REPAINT_MODE; a harness pinned to kontext
    showed door hardware the app never draws.

So it lives here once, and every harness imports it. Do not re-copy it.
"""
import base64
import io
import json
import os

import httpx
from PIL import Image, ImageOps

# app/ lives one level up now that this file is in tests/ (or tools/).
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import supabase
from app.tasks import _draft_post_count, _parse_keep

RENDERER = os.getenv("RENDERER_3D_URL", "http://localhost:3001")


def _mount_ft(ds: dict) -> str:
    """draft_state stores INCHES; the renderer wants feet (useConfigureState /12)."""
    try:
        return str((float(ds.get("mountHeight") or 0)) / 12)
    except (TypeError, ValueError):
        return ""


def build_payload(session_id: str, repaint_mode: str = None) -> tuple[dict, dict]:
    """Returns (payload, row). Mirrors what the app sends, traps included."""
    row = (
        supabase.table("configurations")
        .select("*")
        .eq("id", session_id)
        .execute()
        .data[0]
    )
    ds = row["draft_state"]
    meta = ds.get("_meta") or {}

    # exif_transpose, like _fetch_photo in production: an iPhone original
    # stores its pixels sideways or upside down with an Orientation tag, and
    # without this the harness tone-matched against the wrong part of the photo.
    img = ImageOps.exif_transpose(Image.open(
        io.BytesIO(httpx.get(row["house_photo_url"], timeout=60).content)
    )).convert("RGB")
    if max(img.size) > 1280:
        img.thumbnail((1280, 1280), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=95)
    photo_bytes, (W, H) = buf.getvalue(), img.size

    wc = json.loads(meta.get("wall_corners") or "{}")
    pl = ds.get("selectedProductLine") or {}

    # The frontend stamps these on every unit; reading draft_state raw skips it.
    ss = ds.get("solidStyles") or {}
    walls = json.loads(json.dumps(ds["walls"]))
    for w in walls:
        for m in w.get("unitMaterials") or []:
            m.setdefault("kneewallSolidStyle", ss.get("kneewall", "panel"))
            m.setdefault("transomSolidStyle", ss.get("transom", "panel"))
        if isinstance(w.get("gableGlass"), dict):
            w["gableGlass"].setdefault("solidStyle", ss.get("wing", "panel"))
        # ...and the matched siding colour (wallDataForBackend, flag on in prod).
        if (ds.get("sidingMatch") or {}).get("hex"):
            w["sidingHex"] = ds["sidingMatch"]["hex"]

    # Three capture shapes, each under its own key - mirrors _parse_capture in
    # app/tasks.py. A 6-long "_5pt" would be read as an L plus a corner-top.
    three_wall = "_6pt" in wc
    pts = wc.get("_6pt") or wc.get("_5pt") or wc.get("B")

    payload = {
        "photoBase64": base64.b64encode(photo_bytes).decode(),
        "photoW": W,
        "photoH": H,
        "pts": pts,
        "threeWall": three_wall,
        "singleWall": not three_wall and "_5pt" not in wc and "B" in wc,
        "wallData": json.dumps(walls),
        "wallSystem": pl.get("wall_system") or "4_inch",
        "wallColor": ds.get("wallColor") or "white",
        "roofStyle": ds.get("roofStyle") or "gable",
        "mountHeight": _mount_ft(ds),
        "projectionDistance": ds.get("projectionDistance") or "",
        "wallCombo": ds.get("wallCombo"),
        "includeGableWings": ds.get("includeGableWings", True),
        "roofline": wc.get("_roofline"),
        # Points 7-8 of an under-existing 3-wall capture: the renderer
        # back-projects them to decide how tall to build the walls.
        "roofPts": wc.get("_roofpts"),
        # LIVE mode, or the render is not the one the app makes.
        "repaintMode": repaint_mode or os.getenv("FLUX_REPAINT_MODE", "gpt"),
        # Roof only travels on its own: `walls` is empty for this style, so the
        # footprint cannot be read back off the wall specs the way every other
        # style's is. Without these the renderer draws the 18x10ft fallback box
        # and a harness "proves" a geometry the app never sends.
        "roofOnly": ds.get("roofStyle") == "roof_only",
        "roofOnlyRoof": ds.get("roofOnlySubStyle") or "studio",
        "roofOnlyWidthIn": ds.get("roofOnlyWidthIn") or "",
        "roofOnlyDepthIn": ds.get("roofOnlyDepthIn") or "",
        "roofOnlyWallHeightIn": ds.get("roofOnlyWallHeightIn") or "",
        "roofOnlyOpts": {
            # Same blob refine_render rebuilds from a draft — the raw state, not
            # buildGenerateParams' output. A gutter cannot be told from any other
            # line item without the catalog, so it is off here.
            **_draft_post_count(ds),
            "solidStyle": ds.get("roofOnlySolidStyle") or "panel",
            "wingLeft": ds.get("roofOnlySubStyle") == "studio"
            and bool(ds.get("roofOnlyWingLeft")),
            "wingRight": ds.get("roofOnlySubStyle") == "studio"
            and bool(ds.get("roofOnlyWingRight")),
            "gableSolid": ds.get("roofOnlySubStyle") == "gable"
            and bool(ds.get("roofOnlyGableSolid")),
            "ceiling": "tan"
            if "tan" in ((ds.get("roofType") or {}).get("name") or "").lower()
            else "white",
            "gutter": False,
        },
        "keepRegions": _parse_keep(meta.get("wall_corners") or ""),
    }
    return payload, row


def render_composite(session_id: str, repaint_mode: str = None) -> tuple[bytes, dict]:
    """Free local composite (no AI credits). Returns (jpeg_bytes, renderer_json)."""
    payload, _ = build_payload(session_id, repaint_mode)
    r = httpx.post(f"{RENDERER}/render", timeout=180, json=payload)
    r.raise_for_status()
    j = r.json()
    return base64.b64decode(j["composite"]), j
