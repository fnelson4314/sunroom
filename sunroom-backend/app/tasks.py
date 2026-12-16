from app.worker import celery_app
from app.database import supabase
from app import checkpoints
from app.prompt_builder import (
    build_prompt,
    build_gpt_instruction,
    build_kontext_instruction,
)
from app.observability import note_session
from app.replicate_service import (
    PermanentUpstreamError,
    prepare_and_mask,
    prepare_photo,
    run_flux_fill_lora,
    run_flux_control_dev,
    run_flux_kontext,
    run_flux_polish,
    run_gpt_image,
    restore_unchanged,
    run_nano_banana,
    run_topaz_upscale,
    NANO_FINISH_PROMPT,
    prepare_regional_masks,
    build_silhouette_mask,
    prepare_render_mask,
    composite_masked,
    match_siding,
    siding_contrast,
    composite_bytes_masked,
    union_masks,
    paste_keep,
    subtract_keep,
)
from app.config import validate_uuid
from app.config_gate import (
    gate_passes,
    glass_hallucination_score,
    structure_edge_miss,
)
import httpx

from app.push import send_push
import uuid
import base64
import logging
import json
import math
import os
import random
from concurrent.futures import ThreadPoolExecutor, as_completed
from PIL import Image
import io

logger = logging.getLogger(__name__)

# URL of the Node.js 3D renderer service (set as env var on Railway)
RENDERER_3D_URL = os.environ.get("RENDERER_3D_URL", "http://localhost:3001")
# ONE timeout for every /render call — three callers had their own copy of 90s
# and 90 is BELOW the renderer's own worst case. server.js budgets 30s for the
# page load plus 20s for the scene, and on a failure it relaunches Chrome and
# runs that budget a SECOND time (its browser-died retry). So a wedged Chrome
# needs ~100s to produce a good render on the retry, and at 90s we hung up at
# ~90 — killing the retry just before it answered and leaving an orphaned page
# rendering into a dead connection, while Celery went on to retry the WHOLE
# task against a renderer still busy with the work we abandoned. The client
# must outwait the server's own recovery or that recovery is dead code.
RENDER_TIMEOUT = 120

# How the AI treats the 3D composite. The composite is the source of truth — its
# config/placement are already correct — so the AI should ONLY restyle the grey
# sunroom into photoreal glass/aluminum and change nothing else.
#   "full"       → TRUE inpaint (flux-fill-dev) of the sunroom silhouette only;
#                  pixels outside the mask are preserved exactly (your real
#                  photo). Low strength hugs the composite so the config stays
#                  correct. RECOMMENDED.
#   "controlnet" → flux-canny-dev: regenerates the WHOLE frame from edges. Does
#                  NOT preserve the photo and reinvents the config — kept only
#                  for experimentation, not default.
FLUX_REPAINT_MODE = os.environ.get("FLUX_REPAINT_MODE", "full")
#   "photoreal" → HYBRID: ship the geometrically-exact 3D composite as the
#                 deliverable. FLUX_POLISH=true adds a light img2img realism pass
#                 (flux-dev, low prompt_strength) that preserves config; off = the
#                 raw composite (deterministic, zero AI cost).
FLUX_POLISH = os.environ.get("FLUX_POLISH", "false").lower() == "true"
# REGIONAL GLASS composite: keep the AI's photoreal GLASS only (inside the
# renderer's glass-only mask) and take frames/solids/doors/roof + background
# straight from the EXACT 3D composite. The AI (kontext etc.) adds glass realism
# but CANNOT hallucinate config — the composite is the source of truth for every
# non-glass pixel. Works with any AI mode that produces a full-frame output.
REGIONAL_GLASS = os.environ.get("REGIONAL_GLASS", "false").lower() == "true"
# Inpaint denoise strength. The exact mask confines changes to the sunroom, so
# this can run fairly high safely. Too low (~0.4) leaves a faint ghost; ~0.7 is
# a good start for a solid photoreal sunroom. Lower it if the config drifts,
# raise it toward 0.85 if it still looks washed-out. LoRA off (FLUX_FILL_USE_LORA).
FLUX_REPAINT_STRENGTH = float(os.environ.get("FLUX_REPAINT_STRENGTH", "0.85"))
# Manual vertical nudge (feet) to seat the structure on the ground when the
# traced markers sit slightly above the real patio. Positive drops it down.
STRUCTURE_DROP_FT = float(os.environ.get("STRUCTURE_DROP_FT", "0"))
# ── Parallel variations (feature flag + count, one knob) ──────────────────────
# How many photoreal renders to generate per request. The expensive setup
# (prompt, photo resize, 3D composite, mask) runs ONCE; only the AI repaint is
# fanned out, concurrently, with a distinct seed each → the user picks the best.
#   1  → single render, identical to the old behavior, ZERO extra credit spend.
#   5  → five variations in parallel (≈ same wall-clock, ~5× inference credits).
# Set NUM_VARIATIONS in the backend .env. Clamped to a sane [1, 8].
NUM_VARIATIONS = max(1, min(8, int(os.environ.get("NUM_VARIATIONS", "1"))))
# ── Over-generate + auto-filter (OFF by default; FAIL-SAFE) ───────────────────
# When true: generate OVERGEN_POOL variations, score each with app.judge, and keep
# only the best NUM_VARIATIONS — so the gallery never shows an obvious dud. If the
# judge is unavailable or scores too few, we fall back to the first NUM_VARIATIONS
# unfiltered, so this can only ever HIDE bad renders, never make things worse.
# Config-lock (canny) is untouched. Costs ~POOL/NUM_VARIATIONS× more inference.
OVERGEN_FILTER = os.environ.get("OVERGEN_FILTER", "false").lower() == "true"
OVERGEN_POOL = max(NUM_VARIATIONS, min(8, int(os.environ.get("OVERGEN_POOL", str(NUM_VARIATIONS + 2)))))

# Step 8: composite the AI output over the ORIGINAL photo through structure u
# shadow, so the house, sky, neighbours and far yard stay pixel-exact.
#
# It is a switch because it is also the one thing making a DECK TEAR-OUT
# impossible to show. gpt-image-2 removes a deck cleanly and puts the room on
# grass -- confirmed against the raw `gptout-` output on 2026-09-21 -- and then
# this step pastes the photograph's deck back over it, because the deck is
# outside the structure mask. No prompt can reach it; the re-lock runs after
# the model.
#
# PRODUCTION RUNS "generate" (user, 2026-09-21), and that combination is better
# than either extreme rather than a compromise between them. The first
# generation re-locks, so the render the rep keeps has the house, fence,
# neighbours and sky pixel-exact from the photograph. A touch-up then does NOT,
# and it does not need to: restore_unchanged restores from the PREVIOUS RENDER,
# which is that re-locked one, so everything the edit did not touch is already
# photo-exact and only the region the rep asked about comes from the model.
# Turning the re-lock off everywhere instead ships the model's whole re-render
# -- on that same session it redrew the fence, moved a window on the
# NEIGHBOUR'S house and invented a yellow pipe.
#
# The cost of "generate" is that the deck survives the first render, so
# removing it is always a second call: ~100s and one more credit per job.
#
# ONE variable, parsed ONCE into the two booleans the call sites read. A string
# compared at each site is the hand-enumerated mode gate that readsPixels()
# exists to prevent -- the live pipeline once ran with three passes silently off
# because `gpt` was added as a mode and nobody revisited the call sites.
#   all      both paths re-lock (the original behaviour)
#   generate the first render re-locks, touch-ups do not  <- production
#   none     neither does
# "true"/"false" still mean all/none, so the value that was already set in
# Railway kept meaning what it meant across this change.
_RELOCK = os.environ.get("BACKGROUND_RELOCK", "all").strip().lower()
# Written as "not in", so anything unrecognised -- a typo in the Railway
# dashboard -- degrades to re-locking BOTH, which is the conservative
# behaviour. The other way round, "genrate" would silently ship the model's
# whole re-render of a customer's house and nothing on screen would say so.
# A protection has to be turned off on purpose.
RELOCK_GENERATE = _RELOCK not in ("none", "false")
RELOCK_REFINE = _RELOCK not in ("none", "false", "generate")


def _photo_dimensions(photo_bytes: bytes) -> tuple[int, int]:
    img = Image.open(io.BytesIO(photo_bytes))
    return img.size  # (width, height)


def _parse_capture(
    wall_corners: str,
) -> tuple[list | None, bool, bool, list | None, list | None]:
    """Camera capture JSON → (pts, single_wall, three_wall, roofline, roof_pts).

    Three capture shapes, each under its own key so they can never be confused
    for one another (a 6-long "_5pt" would read as an L plus a corner-top):

      "_5pt"  2-wall L, 5 points (+ optional 6th, the shared corner post's top)
      "_6pt"  3-wall on a flat house wall: the 4-point square where the room
              meets the house, then 2 ground flags at the outer corners
      "B"     1-wall "nook fill", the 4 opening corners (planar pose)

    "_roofline" is the traced existing-roof underside for under-existing rooms.
    "_roofpts" is the 3-wall capture's two clicked roof-EDGE corners (points 7-8);
    the renderer back-projects them to find how tall to build the walls, which the
    six solve points cannot say — they only fix the header at the house.
    """
    if not wall_corners:
        return None, False, False, None, None
    try:
        parsed = json.loads(wall_corners)
    except Exception:
        logger.warning("Could not parse wall_corners")
        return None, False, False, None, None

    pts, single_wall, three_wall = None, False, False
    if "_6pt" in parsed:
        pts, three_wall = parsed["_6pt"], True
    elif "_5pt" in parsed:
        pts = parsed["_5pt"]
    else:
        b = parsed.get("B")
        if isinstance(b, list) and len(b) == 4:
            pts, single_wall = b, True

    roofline = parsed.get("_roofline")
    if not isinstance(roofline, list):
        roofline = None
    roof_pts = parsed.get("_roofpts")
    if not isinstance(roof_pts, list):
        roof_pts = None
    return pts, single_wall, three_wall, roofline, roof_pts


def _parse_keep(wall_corners: str) -> list:
    """The rep's KEEP regions: `_keep` in wall_corners, a list of polygons in
    0-1 photo space. Each is something in the photo the new room is built
    AROUND -- a stone column, a chimney -- and it comes back pixel for pixel.

    Its own reader rather than a sixth return from _parse_capture: that tuple
    is unpacked at four call sites, and none of them but the ones that draw or
    re-lock have any use for this. A malformed entry is dropped, never fatal.
    """
    try:
        raw = json.loads(wall_corners or "{}").get("_keep") or []
    except Exception:
        return []
    polys = []
    for poly in raw if isinstance(raw, list) else []:
        try:
            pts = [(float(x), float(y)) for x, y in poly]
        except Exception:
            continue
        if len(pts) >= 3:
            polys.append(pts)
    return polys


def _draft_post_count(ds: dict) -> dict:
    """Mirror of roofOnlyPostLayout in useConfigureState.ts, as the renderer's
    two fields: {"postCount": ..., "frontPosts": ...}.

    STUDIO  one run across the front: ceil(widthFt / 8) + 1, floored at 2.
    GABLE   FRONT across the gable end, corners included: odd and at least 3,
            default 3 (the middle post carries the peak). SIDE, down each eave
            back to the house, the front corner not counted: ceil(projFt / 8),
            at least 1. The renderer reads a gable's postCount as the positions
            down each side INCLUDING both corners, so that is side + 1.

    The rep's numbers (roofOnlyFrontPosts / roofOnlySidePosts) override either,
    under the same floors, and a gable's front rounds UP to odd. A draft saved
    before those existed carries one roofOnlyPostCount instead: the front on a
    studio, the per-side positions on a gable.

    Only the DRAFT preview needs this; every other path gets the counts the
    frontend already resolved. Keep the two in step.
    """
    def num(key):
        try:
            n = int(float(ds.get(key) or 0))
        except (TypeError, ValueError):
            return 0
        return n if n > 0 else 0

    def run_ft(key):
        try:
            ft = float(ds.get(key) or 0) / 12
        except (TypeError, ValueError):
            return 0.0
        return ft if ft > 0 else 0.0

    legacy = num("roofOnlyPostCount")
    new_style = "roofOnlyFrontPosts" in ds or "roofOnlySidePosts" in ds
    if ds.get("roofOnlySubStyle") == "gable":
        front = num("roofOnlyFrontPosts")
        front = max(3, front if front % 2 else front + 1) if front else 3
        side = num("roofOnlySidePosts") or (
            max(1, legacy - 1) if legacy and not new_style else 0
        )
        if not side:
            d = run_ft("roofOnlyDepthIn")
            side = max(1, math.ceil(d / 8)) if d > 0 else 1
        return {"postCount": side + 1, "frontPosts": front}
    front = num("roofOnlyFrontPosts") or (0 if new_style else legacy)
    if front:
        return {"postCount": max(2, front)}
    w = run_ft("roofOnlyWidthIn")
    return {"postCount": max(2, math.ceil(w / 8) + 1) if w > 0 else 2}


def _odd_front(v) -> int:
    try:
        n = int(v or 0)
    except (TypeError, ValueError):
        n = 0
    n = max(3, n)
    return n if n % 2 else n + 1


def _parse_roof_only_opts(raw: str) -> dict:
    """buildGenerateParams' roofOnlyOpts json → a dict scene.html can trust.

    Never raises. A cover whose options blob is missing or malformed still has
    to render — the rep is standing in a driveway waiting for it — so every key
    falls back to what the style did before these options existed: the two
    corner posts, no solid infill, a white ceiling and no gutter.
    """
    try:
        d = json.loads(raw) if raw else {}
    except (ValueError, TypeError):
        logger.warning("roofOnlyOpts was not valid json — drawing the defaults")
        d = {}
    if not isinstance(d, dict):
        d = {}
    style = d.get("solidStyle")
    return {
        "postCount": max(2, int(d.get("postCount") or 0) or 2),
        # A gable's posts across the gable end, corners included; odd, >= 3.
        # Absent (a studio, or a frontend that predates it) draws the three a
        # gable has always had.
        "frontPosts": _odd_front(d.get("frontPosts")),
        "solidStyle": style if style in ("panel", "vinyl", "hardieboard") else "panel",
        "wingLeft": bool(d.get("wingLeft")),
        "wingRight": bool(d.get("wingRight")),
        "gableSolid": bool(d.get("gableSolid")),
        "ceiling": "tan" if d.get("ceiling") == "tan" else "white",
        "gutter": bool(d.get("gutter")),
        # The house's matched siding (being tested). A cover has no walls to
        # carry it, so it rides here; anything not "#RRGGBB" is dropped.
        **({"sidingHex": d["sidingHex"]} if isinstance(d.get("sidingHex"), str)
           and len(d["sidingHex"]) == 7 and d["sidingHex"][0] == "#"
           and all(c in "0123456789abcdefABCDEF" for c in d["sidingHex"][1:])
           else {}),
        # A cover's deck, for the same reason (server.js deckOf validates it).
        **({"deck": d["deck"]} if isinstance(d.get("deck"), dict) else {}),
    }


def _render_payload(
    photo_bytes: bytes,
    pts: list,
    single_wall: bool,
    three_wall: bool,
    roofline: list | None,
    roof_pts: list | None,
    wall_data: str,
    wall_system: str,
    wall_color: str,
    roof_style: str,
    mount_height: str,
    projection_distance: str,
    include_gable_wings: bool,
    wall_combo: str | None,
    parsed_screen_options,
    roof_only_sub_style: str | None = None,
    roof_only_dims: tuple[str, str, str] = ("", "", ""),
    roof_only_opts: str = "",
    keep_regions: list | None = None,
) -> dict:
    """The /render body for the 3D service. SHARED by the generation task and the
    pre-generation preview so the preview can never show different geometry than
    the render that follows it."""
    photo_w, photo_h = _photo_dimensions(photo_bytes)
    return {
        "photoBase64":       base64.b64encode(photo_bytes).decode(),
        "photoW":            photo_w,
        "photoH":            photo_h,
        "pts":               pts,
        "wallData":          wall_data,
        "wallSystem":        wall_system,
        "wallColor":         wall_color,
        "roofStyle":         roof_style,
        "mountHeight":       mount_height,
        "projectionDistance": projection_distance,
        "dropFt":            STRUCTURE_DROP_FT,
        "roofline":          roofline,
        "roofPts":           roof_pts,
        "includeGableWings": include_gable_wings,
        "wallCombo":         wall_combo,
        "singleWall":        single_wall,
        "threeWall":         three_wall,
        "screenOptions":     parsed_screen_options,
        "repaintMode":       FLUX_REPAINT_MODE,
        # ── Roof only (an attached patio cover: ledger on the house, posts at
        # the two outer corners, no walls) ──────────────────────────────────
        # It reuses the 3-wall CAPTURE and solver verbatim — the footprint is
        # the same rectangle projecting from a flat house wall — so only the
        # DRAWING differs. `roofOnly` is what tells scene.html to put posts
        # there instead of walls; `roofOnlyRoof` is the shape buildRoof needs,
        # since "roof_only" is not a shape.
        #
        # The dimensions travel here because `walls` is empty for this style and
        # server.js reads its footprint off the wall specs for every other one.
        "roofOnly":          roof_style == "roof_only",
        "roofOnlyRoof":      roof_only_sub_style or "studio",
        "roofOnlyWidthIn":   roof_only_dims[0],
        "roofOnlyDepthIn":   roof_only_dims[1],
        "roofOnlyWallHeightIn": roof_only_dims[2],
        # Everything else the cover needs drawn — post count, solid
        # wing/gable + material, ceiling colour, gutter — as ONE json blob
        # rather than seven fields threaded through four files. Parsed here
        # so a malformed blob degrades to defaults instead of 500ing a
        # render the rep is waiting on.
        "roofOnlyOpts":      _parse_roof_only_opts(roof_only_opts),
        # The rep's traced KEEP objects. The renderer draws each EXISTING bay
        # on its trace (snapExistingToKeep) so the photo pasted back inside it
        # never covers a neighbouring unit's frame. Drawing only.
        "keepRegions":       keep_regions or [],
    }


def render_composite_preview(
    house_photo_url: str,
    box_x1: float,
    box_y1: float,
    box_x2: float,
    box_y2: float,
    wall_corners: str = "",
    wall_data: str = "",
    wall_system: str = "4_inch",
    roof_style: str = "studio",
    wall_color: str = "white",
    mount_height: str = "",
    projection_distance: str = "",
    include_gable_wings: bool = True,
    wall_combo: str = None,
    screen_options: str = "",
    roof_only_sub_style: str = None,
    roof_only_width_in: str = "",
    roof_only_depth_in: str = "",
    roof_only_wall_height_in: str = "",
    roof_only_opts: str = "",
) -> dict:
    """3D composite ONLY — no AI, no credits, no DB writes. Runs synchronously
    (a few seconds) so the configurator can show the salesperson exactly how the
    configured structure sits on the house BEFORE spending a generation.

    Same renderer call the real generation makes (shared _render_payload), so
    what the preview shows is what the generation starts from.
    """
    parsed_screen_options = None
    if screen_options:
        try:
            parsed_screen_options = json.loads(screen_options)
        except Exception:
            logger.warning("preview: could not parse screen_options")

    pts, single_wall, three_wall, roofline, roof_pts = _parse_capture(wall_corners)
    if pts is None:
        raise ValueError("No perspective markers in wall_corners")

    photo_bytes = prepare_photo(house_photo_url)

    payload = _render_payload(
        photo_bytes, pts, single_wall, three_wall, roofline, roof_pts, wall_data, wall_system,
        wall_color, roof_style, mount_height, projection_distance,
        include_gable_wings, wall_combo, parsed_screen_options,
        roof_only_sub_style,
        (roof_only_width_in, roof_only_depth_in, roof_only_wall_height_in),
        roof_only_opts,
        _parse_keep(wall_corners),
    )
    with httpx.Client(timeout=RENDER_TIMEOUT) as client:
        resp = client.post(
            f"{RENDERER_3D_URL}/render",
            json=payload,
            headers={"Content-Type": "application/json"},
        )
        resp.raise_for_status()
        body = resp.json()
        composite_b64 = body["composite"]

    data = base64.b64decode(composite_b64)
    # The rep sees the kept stone in the free preview exactly as the model will.
    keep = _parse_keep(wall_corners)
    if keep:
        data = paste_keep(data, photo_bytes, keep)
    path = f"debug-composites/preview-{uuid.uuid4()}.jpg"
    supabase.storage.from_("renders").upload(
        path, data, {"content-type": "image/jpeg"}
    )
    # "fit" is how well the CONFIGURED structure matches the plotted markers.
    # Only the preview surfaces it: a bad fit rolls the camera and the whole
    # structure looks tilted, which is impossible to diagnose from the image.
    return {
        "composite_url": supabase.storage.from_("renders").get_public_url(path),
        "fit": body.get("fit"),
    }


def render_scene_payload(**kwargs) -> dict:
    """The 3D VIEWER's scene: the same solve, with no Chrome and no image.

    Everything the composite needs except the drawing — the camera solve, the
    footprint auto-fit, the wall specs — is milliseconds of linear algebra, and
    the renderer splits it out as solveScene so both paths share ONE answer to
    "where is the camera and how big is the room". A viewer built on a second
    solve would drift from the render it is previewing.

    Takes render_composite_preview's own arguments and goes through the same
    _render_payload, for the same reason: the viewer must show the structure
    that would actually be rendered, not a near-miss.

    Cheap enough to call on every open — no Puppeteer, no queue, no upload. The
    response has no photo in it (the renderer strips it) and is a few KB.
    """
    parsed_screen_options = None
    if kwargs.get("screen_options"):
        try:
            parsed_screen_options = json.loads(kwargs["screen_options"])
        except Exception:
            logger.warning("scene: could not parse screen_options")

    pts, single_wall, three_wall, roofline, roof_pts = _parse_capture(
        kwargs.get("wall_corners") or ""
    )
    if pts is None:
        raise ValueError("No perspective markers in wall_corners")

    # The scene needs the photo's DIMENSIONS (the camera solve is in photo
    # pixels) but not the photo. Resizing it is the honest way to get them — it
    # is the same image the composite solves against, so the viewer's camera
    # matches the render's exactly.
    photo_bytes = prepare_photo(kwargs["house_photo_url"])

    payload = _render_payload(
        photo_bytes, pts, single_wall, three_wall, roofline, roof_pts,
        kwargs.get("wall_data") or "",
        kwargs.get("wall_system") or "4_inch",
        kwargs.get("wall_color") or "white",
        kwargs.get("roof_style") or "studio",
        kwargs.get("mount_height") or "",
        kwargs.get("projection_distance") or "",
        kwargs.get("include_gable_wings", True),
        kwargs.get("wall_combo"),
        parsed_screen_options,
        kwargs.get("roof_only_sub_style"),
        (
            kwargs.get("roof_only_width_in") or "",
            kwargs.get("roof_only_depth_in") or "",
            kwargs.get("roof_only_wall_height_in") or "",
        ),
        kwargs.get("roof_only_opts") or "",
        _parse_keep(kwargs.get("wall_corners") or ""),
    )
    with httpx.Client(timeout=30) as client:
        resp = client.post(
            f"{RENDERER_3D_URL}/scene",
            json=payload,
            headers={"Content-Type": "application/json"},
        )
        resp.raise_for_status()
        return resp.json()


def render_scene_html() -> str:
    """The viewer page, relayed from the renderer.

    The SAME scene.html the composite renders through — served rather than
    copied. A copy in the web bundle would be a second sunroom geometry to keep
    in step, which is the one thing this feature must not create. Relaying it
    also keeps the renderer off the public network: it has no auth of its own,
    and /render spawns a browser for anyone who asks.
    """
    with httpx.Client(timeout=30) as client:
        resp = client.get(f"{RENDERER_3D_URL}/scene.html")
        resp.raise_for_status()
        return resp.text


def _now_iso() -> str:
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).isoformat()


def _append_checkpoint(session_id: str, render_urls: list, render_key: str = "",
                       snapshot: dict = None) -> None:
    """Record a completed generation as a restore point on the session row.

    Deliberately a SEPARATE write from the one that lands the render, and
    deliberately non-fatal: an un-migrated `checkpoints` column, or any error in
    here, must never cost the user the render they just paid for.

    Runs at COMPLETION rather than before the next generation starts, and that
    ordering is the whole trick. `autoSaveDraft` fires on every flow-menu jump,
    so by the time the user presses Generate the row's draft_state is usually
    ALREADY the tweaked config — snapshotting then would file the new
    configuration against the old render.

    But the row can change DURING the run too, so the config, price and photo
    come from `snapshot`, taken when the job claimed the row (QA 2026-10-29,
    finding 4). Only the checkpoints list is read fresh.
    """
    try:
        rows = supabase.table("configurations")\
            .select("draft_state, total_price, checkpoints, house_photo_url")\
            .eq("id", session_id).execute().data
        row = rows[0] if rows else {}
        if snapshot:
            row = {**row, **{k: snapshot.get(k) for k in ("draft_state", "total_price", "house_photo_url")}}
        existing = checkpoints.normalize(row.get("checkpoints"))
        entry = checkpoints.make_entry(
            row, existing, render_urls=render_urls, render_key=render_key or ""
        )
        supabase.table("configurations")\
            .update({
                "checkpoints": [*existing, entry],
                "active_checkpoint": entry["id"],
            })\
            .eq("id", session_id).execute()
        logger.info(
            f"[{session_id}] Checkpoint {entry['label']} saved "
            f"({len(entry['render_urls'])} render(s))"
        )
    except Exception as e:
        logger.warning(
            f"[{session_id}] Could not save checkpoint ({e}) — run the migration: "
            f"ALTER TABLE configurations ADD COLUMN checkpoints jsonb, "
            f"ADD COLUMN active_checkpoint text;"
        )


@celery_app.task(bind=True, max_retries=0, name="app.tasks.refine_render_task")
def refine_render_task(self, session_id: str, request_text: str,
                       source_render_url: str = None) -> dict:
    """Celery wrapper around refine_render.

    The edit is a full image-model call — measured at ~128s — so holding an HTTP
    request open for it is fragile: a phone locking, a tab sleeping or a dropped
    connection loses the response while the work completes invisibly (exactly
    what happened on the first synchronous version, user 2026-08-20). Same
    pattern as generate_sunroom: the client polls instead.

    Progress lives on the session row's `refine_status` so /refine/status can
    report it without a second table.
    """
    def _set(**fields):
        try:
            supabase.table("configurations").update(fields)                .eq("id", session_id).execute()
        except Exception as e:
            logger.warning(f"[{session_id}] refine status write failed: {e}")

    _set(refine_status="working", refine_error=None)
    try:
        result = refine_render(session_id, request_text, source_render_url)
        _set(refine_status="complete")
        return result
    except Exception as e:
        logger.error(f"[{session_id}] refine failed: {e}")
        _set(refine_status="failed", refine_error=str(e)[:400])
        raise


def refine_render(
    session_id: str,
    request_text: str,
    source_render_url: str = None,
) -> dict:
    """Salesperson-driven follow-up edit of an EXISTING render.

    Feeds the previous RENDER back to the image model (not the composite), so
    everything already correct is preserved and only the requested thing changes
    — the same conversational loop that made ChatGPT feel good to work with.

    Synchronous: one model call, a few seconds, so the client just awaits it. The
    structure mask for the background re-lock is regenerated locally from the
    session's own draft_state — free, no AI, no credits — which is why refining
    does not need the original render's masks to have been stored.

    The salesperson's text is DATA, not instructions to the pipeline: it is
    embedded inside our own scoped sentence, never used as the whole prompt.
    """
    row = supabase.table("configurations").select("*").eq("id", session_id)        .execute().data
    if not row:
        raise ValueError("session not found")
    row = row[0]
    ds = row.get("draft_state") or {}
    meta = ds.get("_meta") or {}

    urls = row.get("render_urls") or ([row["render_url"]] if row.get("render_url") else [])
    # The source is CLIENT-SUPPLIED. Unvalidated it named ANY url on the
    # internet, and that url is what the image model is told to fetch and edit,
    # with the result stored on this row. Restrict it to this session's own
    # renders, the same rule select_render_patch applies to a picked render.
    if source_render_url and urls and source_render_url not in urls:
        raise ValueError("source_render_url is not a render of this session")
    src = source_render_url or (urls[-1] if urls else None)
    if not src:
        raise ValueError("no existing render to refine")
    # Only our own bucket (security audit 2026-11, M-1): run_gpt_image fetches
    # this URL inside Railway's private network, same as _fetch_photo.
    from app.replicate_service import PHOTO_URL_PREFIX
    if not PHOTO_URL_PREFIX or not src.startswith(PHOTO_URL_PREFIX):
        raise ValueError("source render is not in storage")

    request_text = (request_text or "").strip()
    if not request_text:
        raise ValueError("no change requested")

    # THE SUFFIX NAMES NOTHING IT WANTS LEFT ALONE (user, 2026-09-21). It used
    # to read "Change nothing else -- the structure, framing, panel layout,
    # doors, roof, house, yard and sky all stay exactly as they are", and three
    # of those nouns are exactly what the model stretched on a real touch-up.
    # This file's most repeated lesson is that a noun in the instruction is a
    # noun the model acts on: "not a hinged entry door" painted hinged doors,
    # and naming a door on a wall the camera could not see painted one eight
    # generations running. Seven prohibitions is seven things to think about.
    #
    # What replaces them is a REASON the picture agrees with, which is the move
    # that finally placed the far-away door after three rounds of restating the
    # instruction had failed ("...because it is the farthest from the camera").
    # Here the reason is that the thing in the photograph already exists.
    #
    # NO PRODUCT NOUN, deliberately. The old wording opened "In this photo of a
    # sunroom", which is wrong for a screened porch and wronger for an open
    # patio cover -- the same mislabelling the prompt sweep found inside
    # build_gpt_instruction on 2026-09-19 and fixed by taking the caller's noun.
    # Moving the reason to the front would have made that worse, so the subject
    # is described by what is TRUE of all three (it is a real place) rather than
    # by what it is. Nothing here has to know the product line.
    #
    # THE PROMPT CANNOT STOP THE REDRAW and is not expected to. gpt-image
    # re-renders the whole frame on every call -- restore_unchanged exists
    # because of that. This only moves how faithfully the untouched parts come
    # back. The bigger instrument is `input_fidelity`, which gpt-image-1 has and
    # gpt-image-2 does not; run_gpt_image already takes a model_slug for it.
    prompt = (
        "This is a photograph of a real place, already built. "
        f"{request_text}. "
        "Everything else in it is correct already — return the photograph "
        "unchanged apart from that."
    )
    logger.info(f"[{session_id}] refine: {prompt}")
    out_url = run_gpt_image(src, prompt)

    # Keep everything the edit did not actually touch. gpt-image redraws the whole
    # frame per call, so without this each request in a chain re-generates — and
    # visibly softens — the parts nobody asked about. See restore_unchanged().
    with httpx.Client(timeout=180) as c:
        final_bytes = restore_unchanged(c.get(out_url).content, c.get(src).content)

    # Background re-lock, same as a generate. Rebuild the mask from the config.
    try:
        photo_url = row.get("house_photo_url") or meta.get("photoUri")
        pts, single_wall, three_wall, roofline, roof_pts = _parse_capture(meta.get("wall_corners") or "")
        if photo_url and pts:
            photo_bytes = prepare_photo(photo_url)
            pl = ds.get("selectedProductLine") or {}
            payload = _render_payload(
                photo_bytes, pts, single_wall, three_wall, roofline, roof_pts,
                json.dumps(ds.get("walls") or []), pl.get("wall_system") or "4_inch",
                ds.get("wallColor") or "white", ds.get("roofStyle") or "gable",
                str((float(ds.get("mountHeight") or 0)) / 12),
                ds.get("projectionDistance") or "",
                ds.get("includeGableWings", True), ds.get("wallCombo"), None,
                ds.get("roofOnlySubStyle"),
                (
                    ds.get("roofOnlyWidthIn") or "",
                    ds.get("roofOnlyDepthIn") or "",
                    ds.get("roofOnlyWallHeightIn") or "",
                ),
                # The draft stores the raw state, not buildGenerateParams'
                # output, so rebuild the blob from the same fields it reads.
                json.dumps(
                    {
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
                        # The draft has no resolved catalog, so a gutter cannot
                        # be told from any other line item here. This path is
                        # the DRAFT preview only; a real generate sends the
                        # frontend's own answer.
                        "gutter": False,
                    }
                ),
                _parse_keep(meta.get("wall_corners") or ""),
            )
            with httpx.Client(timeout=RENDER_TIMEOUT) as c:
                rr = c.post(f"{RENDERER_3D_URL}/render", json=payload,
                            headers={"Content-Type": "application/json"})
                rr.raise_for_status()
                rj = rr.json()
            smask = base64.b64decode(rj["mask"]) if rj.get("mask") else None
            shmask = base64.b64decode(rj["shadowMask"]) if rj.get("shadowMask") else None
            lock = smask
            if smask and shmask:
                try:
                    lock = union_masks(smask, shmask)
                except Exception:
                    pass
            if lock and RELOCK_REFINE:
                # reference="top": keep the REFINED RENDER's resolution. The
                # default scales top down to the base, and here the base is the
                # resized house photo - which threw away half of every refined
                # render (and all of FINAL_UPSCALE's work) on the first edit.
                final_bytes = composite_bytes_masked(
                    final_bytes, photo_bytes, lock, reference="top"
                )
    except Exception as relock_err:
        # The edit itself is still valid without the re-lock; ship it rather than
        # failing the whole request.
        logger.warning(f"[{session_id}] refine re-lock skipped ({relock_err})")

    # KEEP regions hold on a touch-up too, re-lock or not: production does not
    # re-lock refines, and "make it evening" must not repaint the chimney.
    keep = _parse_keep(meta.get("wall_corners") or "")
    photo_url = row.get("house_photo_url") or meta.get("photoUri")
    if keep and photo_url:
        try:
            final_bytes = paste_keep(final_bytes, prepare_photo(photo_url), keep)
        except Exception as keep_err:
            logger.warning(f"[{session_id}] refine keep-paste skipped ({keep_err})")

    # Store whatever we ended up with, in the format it already is — the re-lock
    # emits JPEG, a skipped re-lock leaves restore_unchanged's PNG. Sniffing beats
    # re-encoding: a needless round-trip here is exactly the loss we just removed.
    is_png = final_bytes[1:4] == b"PNG"
    ext, ctype = ("png", "image/png") if is_png else ("jpg", "image/jpeg")
    path = f"renders/{uuid.uuid4()}.{ext}"
    supabase.storage.from_("renders").upload(path, final_bytes, {"content-type": ctype})
    out_url = supabase.storage.from_("renders").get_public_url(path)

    # Append, never replace — every version stays reachable in the editor gallery
    # so a bad request costs nothing but the one call. The same URL is recorded
    # on the ACTIVE checkpoint: V2's wording edits must not follow you back to V1.
    # RE-READ before writing. `row` is ~2 minutes old by now (the model call),
    # and BOTH of these columns are read-modify-write. Two refines in flight, or
    # a refine overlapping a generation, each wrote from its own stale snapshot
    # and silently dropped the other's render -- or, through `checkpoints`, a
    # whole saved version. This does not make the write atomic; it shrinks the
    # window from the length of a model call to the length of one query.
    fresh = row
    try:
        _got = supabase.table("configurations").select(
            "render_urls, render_url, checkpoints, active_checkpoint"
        ).eq("id", session_id).execute().data
        if _got:
            fresh = _got[0]
    except Exception as reread_err:
        logger.warning(f"[{session_id}] refine re-read failed, using the stale row: {reread_err}")
    latest = fresh.get("render_urls") or ([fresh["render_url"]] if fresh.get("render_url") else [])
    new_urls = [*(latest or urls), out_url]
    # THE VERSION THIS EDIT WAS MADE FROM, not whichever is active now. A
    # switch during the ~2 minute call put V2's edited picture on V1 as its
    # live render (QA 2026-10-29, finding 15). Moved on: the edit is filed
    # under its own version and the row's live columns are left alone.
    started_on = row.get("active_checkpoint")
    moved_on = bool(started_on) and started_on != fresh.get("active_checkpoint")
    try:
        patch = {} if moved_on else {"render_urls": new_urls, "render_url": out_url}
        try:
            cps = checkpoints.with_appended_render(
                fresh.get("checkpoints"), started_on or fresh.get("active_checkpoint"), out_url
            )
            if cps:
                patch["checkpoints"] = cps
        except Exception as cp_err:
            logger.warning(f"[{session_id}] refine checkpoint update skipped: {cp_err}")
        if patch:
            supabase.table("configurations").update(patch)\
                .eq("id", session_id).execute()
    except Exception:
        if not moved_on:
            supabase.table("configurations").update({"render_url": out_url})            .eq("id", session_id).execute()
    return {"render_url": out_url, "render_urls": new_urls}


@celery_app.task(bind=True, max_retries=2, name="app.tasks.generate_sunroom")
def generate_sunroom(
    self,
    session_id: str,
    house_photo_url: str,
    selected_option_ids: list,
    box_x1: float,
    box_y1: float,
    box_x2: float,
    box_y2: float,
    wall_data: str = "",
    wall_system: str = "4_inch",
    roof_style: str = "studio",
    wall_color: str = "white",
    mount_height: str = "",
    projection_distance: str = "",
    roof_only_sub_style: str = None,
    # Roof-only's footprint. It has no walls, so unlike every other style these
    # cannot be read back out of wall_data. Exact INCHES.
    roof_only_width_in: str = "",
    roof_only_depth_in: str = "",
    roof_only_wall_height_in: str = "",
    roof_only_opts: str = "",
    under_existing_shape: str = None,
    include_gable_wings: bool = True,
    wall_combo: str = None,
    wall_corners: str = "",
    screen_options: str = "",
    render_key: str = "",
    push_token: str = "",
):
    def is_cancelled() -> bool:
        result = supabase.table("configurations")\
            .select("status")\
            .eq("id", session_id)\
            .execute()
        return result.data and result.data[0]["status"] == "cancelled"

    def upload_bytes(data: bytes, ext: str, folder: str) -> str:
        path = f"{folder}/{uuid.uuid4()}.{ext}"
        content_type = "image/jpeg" if ext == "jpg" else "image/png"
        supabase.storage.from_("renders").upload(
            path, data, {"content-type": content_type}
        )
        return supabase.storage.from_("renders").get_public_url(path)

    try:
        validate_uuid(session_id)
        # So a report reads "generation failed for 322b6521" rather than
        # "generation failed". The id is what makes it reproducible: the row
        # holds the photo, the capture and the exact config that broke.
        note_session(session_id)

        if is_cancelled():
            logger.info(f"[{session_id}] Cancelled before start — aborting")
            return {"status": "cancelled"}

        # CLAIM the row: queued -> generating in ONE conditional update. The
        # generate screen re-sends a job that sits at "queued" too long, because
        # a broker blip can drop a message between Redis handing it over and
        # Celery recording it (2026-09-29, session 5bb85c0e: the job vanished
        # and the rep watched "queued" for 7 minutes). The claim is what makes
        # that re-send safe: whichever copy gets here second finds "generating"
        # and leaves without spending a credit. A Celery RETRY is exempt -- the
        # failure path has already set the row to "failed" by then.
        claim = supabase.table("configurations")\
            .update({"status": "generating", "generating_since": _now_iso()})\
            .eq("id", session_id)
        if self.request.retries == 0:
            claim = claim.eq("status", "queued")
        if not claim.execute().data:
            logger.info(f"[{session_id}] Already claimed by another copy of this job — exiting")
            return {"status": "duplicate"}

        # THE DESIGN THIS RENDER IS MADE FROM, taken now. The checkpoint used to
        # read draft_state at COMPLETION, two minutes later, so any edit made
        # meanwhile (the rep reopening the design, a manager's Override, a
        # version switch) was filed with this render and its price (QA
        # 2026-10-29, finding 4).
        try:
            _snap = supabase.table("configurations")\
                .select("draft_state, total_price, house_photo_url")\
                .eq("id", session_id).execute().data
            design_snapshot = _snap[0] if _snap else None
        except Exception as snap_err:
            logger.warning(f"[{session_id}] could not snapshot the design: {snap_err}")
            design_snapshot = None

        # Screen rooms: structure-wide kneewall / chairrail / handrail. None for
        # every other product line, and both the prompt and the renderer treat
        # absent as "draw none". Parsed here because build_prompt needs it below.
        parsed_screen_options = None
        if screen_options:
            try:
                parsed_screen_options = json.loads(screen_options)
            except Exception:
                logger.warning(f"[{session_id}] Could not parse screen_options")

        # ── Step 1: Build prompt ──────────────────────────────────────────────
        logger.info(f"[{session_id}] Building prompt")
        positive_prompt, negative_prompt = build_prompt(
            selected_option_ids,
            wall_data=wall_data,
            roof_style=roof_style,
            wall_system=wall_system,
            wall_color=wall_color,
            under_existing_shape=under_existing_shape,
            include_gable_wings=include_gable_wings,
            wall_combo=wall_combo,
            screen_options=parsed_screen_options,
        )

        if is_cancelled():
            return {"status": "cancelled"}

        # ── Step 2: Resize house photo ────────────────────────────────────────
        # In memory. prepare_and_mask used to upload the resized JPEG and a
        # bounding-box mask and hand back URLs, and step 3 downloaded the photo
        # straight back -- two uploads and a download for bytes already in hand.
        # The box mask it built is read on ONE fallback branch further down, and
        # that branch still builds it; nothing else ever used either URL.
        logger.info(f"[{session_id}] Resizing house photo")
        photo_bytes = prepare_photo(house_photo_url)

        photo_w, photo_h = _photo_dimensions(photo_bytes)
        logger.info(f"[{session_id}] Photo dimensions: {photo_w}×{photo_h}")

        if is_cancelled():
            return {"status": "cancelled"}

        # ── Step 4: Parse wall_corners ────────────────────────────────────────
        # Shared with the pre-generation preview (see _parse_capture): 5-point
        # capture, the 1-wall "nook fill" 4-corner form, and the under-existing
        # roofline the renderer clips the walls to.
        pts, single_wall, three_wall, roofline, roof_pts = _parse_capture(wall_corners)
        keep_polys = _parse_keep(wall_corners)

        # -- Step 5: 3D render via Node.js service --------------------------------
        # The 3D composite is the ONLY supported render path. No 5-point capture,
        # or a renderer failure, is a hard error -- we fail loudly instead of falling
        # back to a geometrically-wrong render. (The old Python fallback had no wall-
        # combo logic and silently produced misaligned structures.)
        if pts is None:
            raise Exception(
                "No 5-point capture in wall_corners -- cannot render without "
                "perspective markers"
            )

        render_mask_bytes = None  # exact structure mask from the renderer, if any
        logger.info(f"[{session_id}] Calling 3D renderer service at {RENDERER_3D_URL}")
        try:
            render_payload = _render_payload(
                photo_bytes, pts, single_wall, three_wall, roofline, roof_pts, wall_data, wall_system,
                wall_color, roof_style, mount_height, projection_distance,
                include_gable_wings, wall_combo, parsed_screen_options,
                roof_only_sub_style,
                (roof_only_width_in, roof_only_depth_in, roof_only_wall_height_in),
                roof_only_opts,
                keep_polys,
            )

            with httpx.Client(timeout=RENDER_TIMEOUT) as client:
                resp = client.post(
                    f"{RENDERER_3D_URL}/render",
                    json=render_payload,
                    headers={"Content-Type": "application/json"},
                )
                resp.raise_for_status()
                render_data = resp.json()

            # Renderer returns the composite AND an exact structure mask (white
            # sunroom on black) -- pixel-perfect, immune to the tone-mapping that
            # made diff-based masks flag the whole frame.
            composite_bytes = base64.b64decode(render_data["composite"])
            # KEEP regions: the photograph goes back over the structure there,
            # so the model is handed a room built around a stone column it can
            # SEE, rather than asked in words to preserve one it cannot.
            if keep_polys:
                composite_bytes = paste_keep(composite_bytes, photo_bytes, keep_polys)
                logger.info(f"[{session_id}] keep regions: {len(keep_polys)}")
            _render_mask_b64 = render_data.get("mask")
            render_mask_bytes = (
                base64.b64decode(_render_mask_b64) if _render_mask_b64 else None
            )
            # Glass-only mask (white glass on black) for the regional composite.
            # Raw mask feeds the gate + hallucination scorer; the two assembly
            # masks (dilated glass, exact frames) come from prepare_regional_masks.
            _glass_mask_b64 = render_data.get("glassMask")
            glass_mask_bytes = (
                base64.b64decode(_glass_mask_b64) if _glass_mask_b64 else None
            )
            glass_expand_bytes = frames_mask_bytes = None
            if glass_mask_bytes and render_mask_bytes:
                glass_expand_bytes, frames_mask_bytes = prepare_regional_masks(
                    glass_mask_bytes, render_mask_bytes
                )
            # Contact-shadow alpha mask (renderer Pass 4). Unioned into the
            # background re-lock so the shadow survives the photo restore.
            _shadow_mask_b64 = render_data.get("shadowMask")
            shadow_mask_bytes = (
                base64.b64decode(_shadow_mask_b64) if _shadow_mask_b64 else None
            )
            _siding_mask_b64 = render_data.get("sidingMask")
            siding_mask_bytes = (
                base64.b64decode(_siding_mask_b64) if _siding_mask_b64 else None
            )
            siding_hex = render_data.get("sidingHex")
            if siding_hex and siding_mask_bytes and glass_mask_bytes:
                # A matched siding the colour of the glass hides which bay is
                # the door (3294cc1e). Model-only; match_siding restores the tap.
                try:
                    composite_bytes, _darkened = siding_contrast(
                        composite_bytes, siding_mask_bytes, glass_mask_bytes
                    )
                    if _darkened:
                        logger.info(f"[{session_id}] siding too close to glass: darkened for the model")
                except Exception as sc_err:
                    logger.warning(f"[{session_id}] siding contrast failed: {sc_err}")

            logger.info(
                f"[{session_id}] 3D render succeeded "
                f"(composite {len(composite_bytes)}b, "
                f"mask {'yes' if render_mask_bytes else 'none'})"
            )

            # SINGLE SOURCE OF TRUTH for the wall combo: the renderer returns the
            # combo it ACTUALLY drew (explicit, inferred, or geometric auto-detect).
            # If the prompt was built assuming a different pair, rebuild it -- a prompt
            # describing one wall layout over a composite showing the other makes FLUX
            # repaint a scrambled panel patchwork.
            # "ABC" belongs in this list: it is what the renderer returns for a
            # 3-wall capture, and it is exactly the case the request cannot get
            # right on its own (the frontend still sends a 2-wall AB/BC combo
            # for a 3-wall room, and the wall set alone cannot distinguish a
            # 3-wall capture from a 3-wall room shot as a 2-wall L).
            resolved_combo = render_data.get("combo")
            if resolved_combo in ("AB", "BC", "ABC") and resolved_combo != wall_combo:
                logger.info(
                    f"[{session_id}] renderer resolved wall combo "
                    f"{resolved_combo} (request had {wall_combo!r}) -- rebuilding prompt"
                )
                positive_prompt, negative_prompt = build_prompt(
                    selected_option_ids,
                    wall_data=wall_data,
                    roof_style=roof_style,
                    wall_system=wall_system,
                    wall_color=wall_color,
                    under_existing_shape=under_existing_shape,
                    include_gable_wings=include_gable_wings,
                    wall_combo=resolved_combo,
                    screen_options=parsed_screen_options,
                )

            # Upload debug composite + mask
            debug_url = upload_bytes(composite_bytes, "jpg", "debug-composites")
            logger.info(f"[{session_id}] DEBUG 3D composite: {debug_url}")
            if render_mask_bytes:
                dbg_mask = upload_bytes(render_mask_bytes, "png", "debug-composites")
                logger.info(f"[{session_id}] DEBUG structure mask: {dbg_mask}")

        except Exception as render_err:
            raise Exception(f"3D renderer failed: {render_err}") from render_err

        if is_cancelled():
            return {"status": "cancelled"}

        # -- Step 6: Build the FLUX mask ------------------------------------------
        # Mask the ENTIRE rendered sunroom silhouette so the model repaints the whole
        # structure photoreal (controlnet also locks geometry via the composite's
        # edges). Prefer the renderer's EXACT structure mask; fall back to the diff-
        # based silhouette only if the renderer didn't supply one.
        inpaint_image_url = upload_bytes(composite_bytes, "jpg", "house-photos")

        if render_mask_bytes:
            mask_bytes, coverage = prepare_render_mask(render_mask_bytes)
            logger.info(f"[{session_id}] Using exact renderer mask, coverage {coverage:.1%}")
        else:
            mask_bytes, coverage = build_silhouette_mask(composite_bytes, photo_bytes)
            logger.info(f"[{session_id}] Diff silhouette mask, coverage {coverage:.1%}")

        silhouette_mask_bytes = None  # kept for the post-repaint composite step
        if coverage < 0.01 or coverage > 0.85:
            # Implausible mask (near-empty, or ballooned to ~whole frame) -- fall back
            # to the structure bounding box rather than wreck the photo.
            logger.warning(
                f"[{session_id}] Mask coverage {coverage:.1%} implausible -- "
                f"falling back to bounding-box mask"
            )
            _, mask_url = prepare_and_mask(
                house_photo_url, box_x1, box_y1, box_x2, box_y2
            )
            # we don't have bytes for the bbox mask here; Step 8 downloads it
        else:
            mask_url = upload_bytes(mask_bytes, "png", "masks")
            silhouette_mask_bytes = mask_bytes

        repaint_strength = FLUX_REPAINT_STRENGTH
        logger.info(f"[{session_id}] DEBUG repaint mask: {mask_url}")

        if is_cancelled():
            return {"status": "cancelled"}

        # ── Steps 7 + 8: AI repaint, fanned out into NUM_VARIATIONS ───────────
        # Everything above (prompt, resized photo, 3D composite, mask) is shared
        # across variations and already done. Only the AI repaint + the
        # background-restore composite differ per variation, so we run them
        # concurrently with a distinct seed each and let the user pick the best.
        #
        # The masked-composite step (Step 8) restores everything outside the
        # sunroom from the ORIGINAL photo, so the house/pool/sky stay pixel-
        # identical and any stray text artifacts are discarded. For controlnet
        # mode this is required (the model renoises the whole frame).
        needs_composite = FLUX_REPAINT_MODE in (
            "full", "controlnet", "kontext", "photoreal", "gpt",
        )

        # Kontext mode: instruction-based image EDIT of the composite. Short
        # instruction — the composite image itself carries the config.
        kontext_instruction = None
        if FLUX_REPAINT_MODE == "gpt":
            # Short on purpose — see build_gpt_instruction.
            # Say what the RENDERER reported, before the instruction is built
            # from it. Both of these arrive only from a renderer running the
            # current server.js, and both silently degrade to the old wording
            # when they are missing — which is indistinguishable, in the
            # instruction alone, from a config that genuinely has no door on a
            # visible wall. Print them so a stale process is one line to spot.
            logger.info(
                f"[{session_id}] renderer reported: visibleWalls="
                f"{render_data.get('visibleWalls')} doorSpots="
                f"{render_data.get('doorSpots')} coverPosts="
                f"{render_data.get('coverPosts')}"
            )
            kontext_instruction = build_gpt_instruction(
                wall_system=wall_system,
                wall_color=wall_color,
                wall_data=wall_data,
                # Roof-only is an OPEN patio cover, which is the one shape this
                # model's prior wants to fill in with walls — unless a wing or
                # the gable was sold solid, in which case saying "open on every
                # side" is the thing that would delete it.
                roof_style=roof_style,
                # None (an older renderer, a harness, or a camera that could
                # not be solved) keeps today's wording; only an explicit
                # False drops the shingle sentence. See roofVisible() in
                # server.js and build_gpt_instruction.
                roof_visible=render_data.get("roofVisible"),
                # Under an existing roof: whether a gable/wing panel is drawn.
                include_gable_wings=include_gable_wings,
                # Roof only: the posts the camera sees, so the count is stated
                # (session e4f77f4d lost two of six). None keeps the old wording.
                cover_posts=render_data.get("coverPosts"),
                # The sub-style is not in the options blob — it travels as
                # its own field — and the open-gable clause needs it. Merged
                # here rather than plumbed through _parse_roof_only_opts, so
                # nothing else has to learn about it.
                roof_only_opts={
                    **_parse_roof_only_opts(roof_only_opts),
                    "gable": roof_only_sub_style == "gable",
                },
                # Only describe walls the composite actually shows. The renderer
                # is the one thing that knows which it drew facing the camera —
                # same contract as the resolved combo above. Without this the
                # door clause can name a door on a wall with zero pixels, and
                # "pay very close attention to the door" over no door is an
                # instruction to invent one (session eaf356c5, 8 for 8).
                visible_walls=render_data.get("visibleWalls"),
                # Where those doors are across the picture. "A door exists" is
                # not enough to place one when it is the farthest, smallest
                # unit in the frame (session 2e71aae7: bay 1 of 4, 59px wide
                # against a 159px bay at the near end).
                door_spots=render_data.get("doorSpots"),
                # A screen room's kneewall skirt is drawn from THIS, not from
                # wallData, so without it the builder cannot tell a porch that
                # is mesh to the floor from one with a solid band across the
                # bottom — and it must not claim the first on a guess.
                screen_options=parsed_screen_options,
            )
            logger.info(f"[{session_id}] GPT instruction: {kontext_instruction}")
        elif FLUX_REPAINT_MODE == "kontext":
            kontext_instruction = build_kontext_instruction(
                wall_system=wall_system,
                wall_color=wall_color,
                roof_style=roof_style,
                # Lets the instruction name the ACTUAL solid style (vinyl 4in vs
                # hardieboard 8in courses) and door style (sliding vs hinged vs
                # french). The composite draws these correctly, but without the
                # words the model copied the house's siding and invented door
                # types (user 2026-08-19).
                wall_data=wall_data,
                # Lets the instruction name a door wall by its camera position.
                wall_combo=wall_combo,
            )
            logger.info(f"[{session_id}] Kontext instruction: {kontext_instruction}")

        # Pre-fetch the composite mask ONCE (not per variation) when we'll need it.
        composite_mask_bytes = silhouette_mask_bytes
        if needs_composite and composite_mask_bytes is None:
            try:
                with httpx.Client(timeout=30) as client:
                    composite_mask_bytes = client.get(mask_url).content
            except Exception as mask_err:
                logger.warning(f"[{session_id}] Could not prefetch mask ({mask_err})")

        # Background re-lock mask = structure ∪ contact shadow, so the rendered
        # ground shadow survives the photo restore (the gate and tone-match keep
        # using the pure structure mask — ground pixels stay out of both).
        lock_mask_bytes = composite_mask_bytes
        if composite_mask_bytes is not None and shadow_mask_bytes is not None:
            try:
                lock_mask_bytes = union_masks(composite_mask_bytes, shadow_mask_bytes)
            except Exception as um_err:
                logger.warning(f"[{session_id}] shadow-mask union failed ({um_err})")
        # Cut the KEEP regions out LAST, after the 64px grow and the shadow
        # union, or either one paints the model's stone back over the photo's.
        if keep_polys and lock_mask_bytes is not None:
            lock_mask_bytes = subtract_keep(lock_mask_bytes, keep_polys)

        def render_one(index: int, seed: int) -> str:
            """One photoreal variation: AI repaint (Step 7) + background restore
            (Step 8). Returns the final render URL. Raises on failure so the
            caller can skip just this variation."""
            if FLUX_REPAINT_MODE == "photoreal":
                # HYBRID: the 3D composite is already geometrically EXACT. Ship it
                # as the deliverable — optionally through a LIGHT img2img polish
                # (low prompt_strength) that adds photographic realism without
                # redesigning config. The composite step below still restores
                # everything outside the sunroom from the real photo.
                out_url = (
                    run_flux_polish(inpaint_image_url, seed=seed)
                    if FLUX_POLISH
                    else inpaint_image_url
                )
            elif FLUX_REPAINT_MODE == "gpt":
                # OpenAI gpt-image edit. Held the drawn config on a whole-wall
                # door where every Kontext variant and every LoRA checkpoint
                # regularized it away (user A/B, 2026-08-20).
                out_url = run_gpt_image(inpaint_image_url, kontext_instruction)
            elif FLUX_REPAINT_MODE == "kontext":
                # Glass-pass model (bake-off winner 2026-08-15: nano-banana-pro —
                # clearly the most photoreal glass/roof; structure comes from the
                # composite via the regional mask, so its cost buys pure realism).
                glass_model = os.environ.get("GLASS_PASS_MODEL", "")
                if "nano-banana" in glass_model:
                    out_url = run_nano_banana(
                        glass_model, inpaint_image_url, kontext_instruction
                    )
                else:
                    out_url = run_flux_kontext(
                        input_image_url=inpaint_image_url,
                        instruction=kontext_instruction,
                        seed=seed,
                    )
            elif FLUX_REPAINT_MODE == "controlnet":
                out_url = run_flux_control_dev(
                    control_image_url=inpaint_image_url,
                    prompt=positive_prompt,
                    wall_system=wall_system,
                    roof_style=roof_style,
                    seed=seed,
                )
            else:
                out_url = run_flux_fill_lora(
                    image_url=inpaint_image_url,
                    mask_url=mask_url,
                    prompt=positive_prompt,
                    negative_prompt=negative_prompt,
                    wall_system=wall_system,
                    roof_style=roof_style,
                    strength=repaint_strength,
                    seed=seed,
                )

            assembly_bytes = None  # the guaranteed regional assembly (gate reference)
            if REGIONAL_GLASS and glass_expand_bytes is not None:
                # Two-step assembly: (1) AI glass through the DILATED glass mask —
                # covers the pane-edge ring so no composite teal can halo the
                # panes; (2) the composite's exact FRAMES pasted back on top,
                # overwriting any AI bleed. Glass reaches the exact pane edge,
                # frames stay pixel-exact.
                ai_url = out_url
                try:
                    assembly_bytes = composite_masked(
                        out_url, composite_bytes, glass_expand_bytes
                    )
                    assembly_bytes = composite_bytes_masked(
                        composite_bytes, assembly_bytes, frames_mask_bytes
                    )
                    # Background outside structure ∪ shadow → the ORIGINAL photo
                    # pixels (the composite's background is a JPEG-round-tripped
                    # render of it — visibly softer).
                    if lock_mask_bytes is not None:
                        assembly_bytes = composite_bytes_masked(
                            assembly_bytes, photo_bytes, lock_mask_bytes
                        )
                    out_url = upload_bytes(assembly_bytes, "jpg", "renders")
                    logger.info(f"[{session_id}] [v{index}] Regional glass composite applied")
                except Exception as comp_err:
                    logger.warning(
                        f"[{session_id}] [v{index}] Regional glass composite failed "
                        f"({comp_err}) — using raw AI output"
                    )
                # Deterministic seed quality: edge density the AI INVENTED inside
                # glass panes (hallucinated mid-pane mullions). Used by the overgen
                # filter to pick the cleanest seeds — replaces the VLM judge on
                # this path. Non-fatal: unscored seeds just rank last.
                try:
                    with httpx.Client(timeout=60) as _c:
                        _ai_bytes = _c.get(ai_url).content
                    glass_scores[index] = glass_hallucination_score(
                        _ai_bytes, composite_bytes, glass_mask_bytes
                    )
                    logger.info(
                        f"[{session_id}] [v{index}] glass hallucination score "
                        f"{glass_scores[index]:.4f}"
                    )
                except Exception as sc_err:
                    logger.warning(f"[{session_id}] [v{index}] glass score failed: {sc_err}")
            elif RELOCK_GENERATE and needs_composite and composite_mask_bytes is not None:
                try:
                    composited_bytes = composite_masked(
                        out_url, photo_bytes, lock_mask_bytes
                    )
                    if siding_mask_bytes and siding_hex:
                        # The model follows the colour WORD, not the drawn
                        # siding; this puts it back on the rep's tap.
                        try:
                            composited_bytes = match_siding(
                                composited_bytes, siding_mask_bytes, siding_hex
                            )
                        except Exception as sm_err:
                            logger.warning(f"[{session_id}] siding match failed: {sm_err}")
                    out_url = upload_bytes(composited_bytes, "jpg", "renders")
                    logger.info(f"[{session_id}] [v{index}] Masked composite applied")
                except Exception as comp_err:
                    logger.warning(
                        f"[{session_id}] [v{index}] Masked composite failed "
                        f"({comp_err}) — using raw AI output"
                    )
            elif keep_polys:
                # No background re-lock, but a KEEP region is a promise to the
                # rep that the stone ships as photographed, so it holds anyway.
                with httpx.Client(timeout=60) as _c:
                    _raw = _c.get(out_url).content
                out_url = upload_bytes(
                    paste_keep(_raw, photo_bytes, keep_polys), "jpg", "renders"
                )

            # Finishing polish (hybrid item 6): a LIGHT img2img pass over the
            # ASSEMBLED image (exact structure + AI glass/roof) to unify it into a
            # single photograph. GATED: the finish is the one place the AI touches
            # structure again, so every polished render is compared to the
            # guaranteed assembly (edge drift in structure-minus-glass). Drift →
            # retry once (new seed, lower strength) → still drift → ship the
            # assembly, which is guaranteed-correct. Skipped in photoreal mode,
            # which already polished the raw composite instead.
            if FLUX_POLISH and FLUX_REPAINT_MODE != "photoreal":
                base_strength = float(os.environ.get("FLUX_FINISH_STRENGTH", "0.2"))
                finish_model = os.environ.get("FINISH_MODEL", "flux-dev")
                for attempt in range(2):
                    strength = max(0.1, base_strength - 0.05 * attempt)
                    try:
                        if "nano-banana" in finish_model:
                            # No strength/seed knobs — a retry is just a fresh
                            # stochastic sample; the gate decides if it held.
                            polished_url = run_nano_banana(
                                finish_model, out_url, NANO_FINISH_PROMPT
                            )
                        else:
                            polished_url = run_flux_polish(
                                out_url, seed=seed + attempt * 1000, strength=strength
                            )
                        if composite_mask_bytes is None:
                            out_url = polished_url  # no mask → no re-lock, no gate
                            break
                        pb = composite_masked(polished_url, photo_bytes, lock_mask_bytes)
                        if assembly_bytes is not None:
                            ok, score = gate_passes(
                                pb, assembly_bytes, composite_mask_bytes, glass_mask_bytes
                            )
                            if not ok:
                                if attempt == 0:
                                    logger.warning(
                                        f"[{session_id}] [v{index}] finish drifted "
                                        f"({score:.3f}) — retrying at {strength - 0.05:.2f}"
                                    )
                                    continue
                                logger.warning(
                                    f"[{session_id}] [v{index}] finish drifted again "
                                    f"({score:.3f}) — shipping guaranteed assembly"
                                )
                                break  # out_url is already the assembly
                        out_url = upload_bytes(pb, "jpg", "renders")
                        logger.info(
                            f"[{session_id}] [v{index}] Finishing polish applied "
                            f"(strength={strength}, attempt={attempt})"
                        )
                        break
                    except Exception as fin_err:
                        logger.warning(
                            f"[{session_id}] [v{index}] Finishing polish failed "
                            f"({fin_err}) — using un-polished composite"
                        )
                        break
            return out_url

        # Over-generate a larger pool when the filter is on, so we can drop duds.
        # photoreal is deterministic (no AI) — one pass, no pool / no filter.
        n = (
            1 if FLUX_REPAINT_MODE == "photoreal"
            else OVERGEN_POOL if OVERGEN_FILTER
            else NUM_VARIATIONS
        )
        base_seed = random.randint(1, 2_000_000_000)
        logger.info(
            f"[{session_id}] Running {n} variation(s) "
            f"(mode={FLUX_REPAINT_MODE}, strength={repaint_strength}"
            f"{', overgen-filter ON' if OVERGEN_FILTER else ''})"
        )

        results: list[str | None] = [None] * n
        glass_scores: dict[int, float] = {}  # index -> in-glass hallucination score
        # Kept so a total failure can say whether it is worth retrying. A
        # variation that died on bad credentials will die the same way next
        # time, and the retry re-runs the 3D composite too.
        var_errors: list[Exception] = []
        with ThreadPoolExecutor(max_workers=n) as pool:
            future_to_index = {
                pool.submit(render_one, i, base_seed + i): i for i in range(n)
            }
            for future in as_completed(future_to_index):
                i = future_to_index[future]
                try:
                    results[i] = future.result()
                    logger.info(f"[{session_id}] [v{i}] complete: {results[i]}")
                except Exception as var_err:
                    var_errors.append(var_err)
                    logger.warning(f"[{session_id}] [v{i}] failed: {var_err}")

        if is_cancelled():
            logger.info(f"[{session_id}] Cancelled after Replicate returned — discarding")
            return {"status": "cancelled"}

        # Keep submission order (variation 0..n-1) so the gallery is stable.
        render_urls = [url for url in results if url]
        if not render_urls:
            # Preserve permanence through the collapse. Every variation failing
            # for a reason a retry cannot fix makes the WHOLE job unretryable —
            # otherwise "all variations failed" is an opaque Exception and the
            # task re-renders the composite twice more to reach the same 401.
            if var_errors and all(
                isinstance(err, PermanentUpstreamError) for err in var_errors
            ):
                raise PermanentUpstreamError(
                    f"all variations failed: {var_errors[0]}"
                )
            raise Exception("all variations failed")

        # Over-generate filter: score the pool, keep the best NUM_VARIATIONS.
        # FAIL-SAFE — if judging is unavailable or scores too few, fall back to the
        # first NUM_VARIATIONS unfiltered. Never shows more than NUM_VARIATIONS.
        #
        # Regional path: rank by the DETERMINISTIC in-glass hallucination score
        # (lower = cleaner panes) instead of the VLM judge — free, instant, and
        # it measures exactly the one thing the AI can still get wrong here.
        # STRUCTURE-FIDELITY RANKING (2026-08-20) — the general config filter.
        # Measured on job 35: identical seeds pass/fail across THREE different LoRA
        # checkpoints, so a wall coming back wrong is sampling variance, not model
        # quality — ~2 in 5 draws hold a hard config. Variance is beaten by
        # selection, so generate a pool and keep the draw that best preserved the
        # DRAWN STRUCTURE. drift_score measures edge disagreement inside
        # structure-minus-glass, which is where every config decision lives:
        # frames, mullions, kneewall bands, transom bands, gable divisions, door
        # stiles. Glass is excluded because reflections legitimately vary.
        #
        # Deliberately NOT door-specific. A door wall was the case that surfaced
        # this, but any config the model regularizes away (a lone solid panel, an
        # odd transom, a wing) moves the same edges and ranks the same way.
        #
        # The absolute number is meaningless here (flat CGI vs a photograph scores
        # ~0.2 even when perfect) — only the ORDER across candidates matters, and
        # they all share the same composite, so the CGI-vs-photo penalty is common
        # to all of them and cancels out of the comparison.
        structure_scores: dict[int, float] = {}
        if (
            OVERGEN_FILTER
            and len(render_urls) > NUM_VARIATIONS
            and composite_bytes is not None
            and render_mask_bytes is not None
        ):
            for i, u in enumerate(results):
                if not u:
                    continue
                try:
                    with httpx.Client(timeout=60) as c:
                        cand = c.get(u).content
                    structure_scores[i] = structure_edge_miss(
                        cand, composite_bytes, render_mask_bytes
                    )
                except Exception as sc_err:
                    logger.warning(
                        f"[{session_id}] structure score failed for v{i}: {sc_err}"
                    )
            if len(structure_scores) >= NUM_VARIATIONS:
                order = sorted(structure_scores, key=lambda i: structure_scores[i])
                kept_idx = sorted(order[:NUM_VARIATIONS])
                logger.info(
                    f"[{session_id}] overgen filter (structure fidelity): kept "
                    f"{kept_idx} of {len(render_urls)} — scores "
                    + ", ".join(
                        f"v{i}={structure_scores[i]:.3f}"
                        + ("  <-- kept" if i in kept_idx else "")
                        for i in sorted(structure_scores)
                    )
                )
                render_urls = [results[i] for i in kept_idx]

        if not structure_scores and (
            OVERGEN_FILTER
            and len(render_urls) > NUM_VARIATIONS
            and REGIONAL_GLASS
            and len(glass_scores) >= NUM_VARIATIONS
        ):
            order = sorted(
                (i for i in range(n) if results[i]),
                key=lambda i: glass_scores.get(i, float("inf")),
            )
            kept_idx = sorted(order[:NUM_VARIATIONS])  # stable gallery order
            logger.info(
                f"[{session_id}] overgen filter (deterministic): kept "
                f"{kept_idx} of {len(render_urls)} "
                f"(scores {[round(glass_scores.get(i, -1), 4) for i in kept_idx]})"
            )
            render_urls = [results[i] for i in kept_idx]
        elif not structure_scores and OVERGEN_FILTER and len(render_urls) > NUM_VARIATIONS:
            try:
                from app.judge import score_render

                scored: list[tuple[float | None, str]] = []
                with ThreadPoolExecutor(max_workers=len(render_urls)) as jpool:
                    jfut = {
                        jpool.submit(score_render, u, positive_prompt): u
                        for u in render_urls
                    }
                    for f in as_completed(jfut):
                        try:
                            scored.append((f.result(), jfut[f]))
                        except Exception:
                            scored.append((None, jfut[f]))
                valid = [(s, u) for s, u in scored if s is not None]
                if len(valid) >= NUM_VARIATIONS:
                    valid.sort(key=lambda x: x[0], reverse=True)
                    kept = [u for _, u in valid[:NUM_VARIATIONS]]
                    logger.info(
                        f"[{session_id}] overgen filter: kept {len(kept)}/"
                        f"{len(render_urls)} (scores "
                        f"{[round(s, 1) for s, _ in valid]})"
                    )
                    render_urls = kept
                else:
                    logger.info(
                        f"[{session_id}] overgen filter: only {len(valid)} scored — "
                        f"showing first {NUM_VARIATIONS} unfiltered"
                    )
                    render_urls = render_urls[:NUM_VARIATIONS]
            except Exception as jerr:
                logger.warning(
                    f"[{session_id}] overgen filter failed ({jerr}) — "
                    f"showing first {NUM_VARIATIONS} unfiltered"
                )
                render_urls = render_urls[:NUM_VARIATIONS]
        elif OVERGEN_FILTER:
            # Pool produced <= NUM_VARIATIONS usable renders; nothing to filter.
            render_urls = render_urls[:NUM_VARIATIONS]

        # Final 2K upscale (topaz CGI: fidelity-only, drift 0.014 in the bake-off)
        # AFTER filtering, so dropped pool seeds never pay for it. Non-fatal per
        # image — an upscale failure ships the 1280px render.
        if os.environ.get("FINAL_UPSCALE", "false").lower() == "true":
            upscaled = []
            for u in render_urls:
                try:
                    up_url = run_topaz_upscale(u)
                    with httpx.Client(timeout=180) as _c:
                        _ub = _c.get(up_url).content
                    upscaled.append(upload_bytes(_ub, "jpg", "renders"))
                except Exception as up_err:
                    logger.warning(f"[{session_id}] upscale failed ({up_err}) — keeping 1280px")
                    upscaled.append(u)
            render_urls = upscaled
            logger.info(f"[{session_id}] Final 2x upscale applied to {len(render_urls)} render(s)")

        primary_url = render_urls[0]
        # Persist the full list in render_urls; keep render_url = first for the
        # screens (quote, session detail) that still read the single column.
        try:
            supabase.table("configurations")\
                .update({
                    "status": "complete",
                    "render_url": primary_url,
                    "render_urls": render_urls,
                })\
                .eq("id", session_id)\
                .execute()
        except Exception as col_err:
            # render_urls column not migrated yet — degrade gracefully to single.
            logger.warning(
                f"[{session_id}] Could not write render_urls ({col_err}) — "
                f"run the migration: ALTER TABLE configurations "
                f"ADD COLUMN render_urls jsonb;"
            )
            supabase.table("configurations")\
                .update({"status": "complete", "render_url": primary_url})\
                .eq("id", session_id)\
                .execute()

        _append_checkpoint(session_id, render_urls, render_key, design_snapshot)

        logger.info(
            f"[{session_id}] Generation complete: {len(render_urls)}/{n} "
            f"variation(s), primary {primary_url}"
        )
        # The rep is talking to the customer, not watching the spinner. No-ops
        # when there is no token, and never raises — a finished render must not
        # fail over a notification.
        send_push(
            push_token,
            "Your design is ready",
            "The sunroom render finished. Tap to view it.",
            {"session_id": session_id},
        )
        return {
            "status": "complete",
            "render_url": primary_url,
            "render_urls": render_urls,
        }

    except Exception as e:
        if is_cancelled():
            logger.info(f"[{session_id}] Exception during cancelled task — suppressing")
            return {"status": "cancelled"}
        logger.error(f"[{session_id}] Generation failed: {str(e)}")
        # The price and size columns were written BEFORE the pipeline ran, so
        # they describe the design we were about to draw. Nothing was drawn, so
        # put them back to the one that exists -- otherwise the home card and
        # the customer's share page quote a render that does not exist. The
        # rep's edited draft_state is left alone; it is what they will retry.
        failed_patch = {"status": "failed"}
        try:
            _prev = supabase.table("configurations").select(
                "checkpoints, active_checkpoint").eq("id", session_id).execute().data
            if _prev:
                failed_patch.update(checkpoints.rollback_live_price(_prev[0]))
        except Exception as roll_err:
            logger.warning(f"[{session_id}] could not roll back live columns: {roll_err}")
        supabase.table("configurations").update(failed_patch).eq(
            "id", session_id
        ).execute()
        send_push(
            push_token,
            "Generation failed",
            "The sunroom render did not finish.",
            {"session_id": session_id},
        )
        # A retry re-runs EVERYTHING, the 3D composite included. That is right
        # for a timeout or a 5xx and wrong for bad credentials, no billing or a
        # rejected request: the same call fails the same way, and the only
        # result is more renderer load. Fail once, loudly.
        if isinstance(e, PermanentUpstreamError):
            logger.error(
                f"[{session_id}] Not retrying — this cannot succeed until it is "
                f"fixed upstream: {e}"
            )
            raise
        raise self.retry(exc=e, countdown=10)
