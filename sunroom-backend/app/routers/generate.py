from fastapi import APIRouter, HTTPException, Depends, Response
from pydantic import BaseModel
from typing import List, Optional
from app.tasks import (
    generate_sunroom,
    refine_render_task,
    render_composite_preview,
    render_scene_payload,
    render_scene_html,
)
from app.database import supabase
from app.config import validate_uuid
from app.worker import celery_app
from app.auth import Identity, load_owned_session, require_identity
from app import checkpoints as cp
from app.rate_limit import charge_daily, rate_limit
import logging

router = APIRouter()
logger = logging.getLogger(__name__)

# Cap generation starts per client. The endpoint spends Replicate credits, so this
# is the money-protecting limit — generous enough for real use (a person kicks off
# a handful of renders), tight enough that a loop can't drain the budget. Tune via
# these constants. Status/cancel are auth-only (polling must not be throttled).
GENERATE_MAX_PER_WINDOW = 10
GENERATE_WINDOW_SECONDS = 60


class GenerateRequest(BaseModel):
    session_id: str
    house_photo_url: str
    selected_options: List[str]
    box_x1: Optional[float] = None
    box_y1: Optional[float] = None
    box_x2: Optional[float] = None
    box_y2: Optional[float] = None
    wall_data: Optional[str] = None
    wall_system: Optional[str] = "4_inch"
    roof_style: Optional[str] = "studio"
    # ── new fields ────────────────────────────────────────────
    wall_color: Optional[str] = "white"
    mount_height: Optional[str] = ""
    projection_distance: Optional[str] = ""
    roof_only_sub_style: Optional[str] = None
    # A roof-only job has NO walls, so its footprint cannot ride in wall_data
    # the way every other style's does. Exact INCHES, like every other geometry
    # input. Without these the renderer fell back to a hardcoded 18x10ft roof.
    roof_only_width_in: Optional[str] = ""
    roof_only_depth_in: Optional[str] = ""
    roof_only_wall_height_in: Optional[str] = ""
    # json: postCount, frontPosts, solidStyle, wingLeft/wingRight, gableSolid, ceiling,
    # gutter. One field because seven would be seven edits in four files.
    roof_only_opts: Optional[str] = ""
    under_existing_shape: Optional[str] = None
    # Under-existing: True = add a new gable/wing infill above the header;
    # False = "walls only" (keep the existing gable). Default True.
    include_gable_wings: Optional[bool] = True
    # Which two walls to render (AB → A+B, BC → B+C). All designed walls priced.
    wall_combo: Optional[str] = None
    wall_corners: Optional[str] = ""
    # Screen rooms (2_inch): structure-wide kneewall / chairrail / handrail as a
    # JSON string. They run across every wall, so they can't ride in wall_data.
    screen_options: Optional[str] = ""
    # Opaque fingerprint of the render-affecting inputs, computed by the frontend
    # (contexts/DesignSession renderKey). Stored on the checkpoint so switching
    # back to an earlier design and pressing Generate can reuse its render
    # instead of paying for the same picture twice.
    render_key: Optional[str] = ""
    # Expo push token of the device that started this generation, when it has
    # one. Per generation, not a device registry: the only thing anyone wants
    # notifying about is the render they just asked for, so a token that expires
    # with the job is the whole lifecycle. Empty is the normal case (see
    # sunroom-app/services/notify.ts).
    push_token: Optional[str] = ""

    class Config:
        extra = "ignore"


@router.post("/")
async def start_generation(
    body: GenerateRequest,
    me: Identity = Depends(require_identity),
    _rl: None = Depends(rate_limit(GENERATE_MAX_PER_WINDOW, GENERATE_WINDOW_SECONDS, "generate")),
):
    validate_uuid(body.session_id)

    for option_id in body.selected_options:
        validate_uuid(option_id)

    # Authorize BEFORE queueing. This endpoint spends Replicate credits against
    # a session id supplied by the caller, so an unchecked id is both someone
    # else's data and someone else's money.
    load_owned_session(body.session_id, me, "id")

    # ONE RENDER AT A TIME PER DESIGN (QA 2026-10-29, finding 4). A start
    # while the worker is still on this row used to queue a job whose claim
    # then found "generating" and quietly exited, so the rep's new design was
    # never drawn and the old render came back in its place. A claim older
    # than 15 minutes is a worker that died mid-run: let the new one through.
    try:
        cur = load_owned_session(body.session_id, me, "status, generating_since")
    except HTTPException:
        raise
    except Exception:
        cur = {}  # column not migrated: the old behaviour
    if cur.get("status") == "generating" and cur.get("generating_since"):
        from datetime import datetime, timezone, timedelta
        since = datetime.fromisoformat(str(cur["generating_since"]).replace("Z", "+00:00"))
        if datetime.now(timezone.utc) - since < timedelta(minutes=15):
            raise HTTPException(
                status_code=409,
                detail="This design's last render is still running. It will appear "
                "in its saved versions in a couple of minutes; generate again after that.",
            )
        supabase.table("configurations").update({"status": "queued"})\
            .eq("id", body.session_id).eq("status", "generating").execute()

    # The day's money ceiling, counted only now that the request is accepted.
    charge_daily(me, "ai")

    # A generate is the rep committing to the design: a row the camera made
    # automatically (auto_created) becomes a real session, which Home's
    # "Discard & leave" will no longer delete. Never fatal.
    try:
        supabase.table("configurations").update({"auto_created": False})\
            .eq("id", body.session_id).eq("auto_created", True).execute()
    except Exception as e:
        logger.warning(f"could not clear auto_created: {e}")

    try:
        # Never knock a RUNNING job back to "queued": the generate screen
        # re-sends a job that looks lost, and if the original was claimed in the
        # meantime, resetting it here would let the re-sent copy claim it too
        # and run a second, paid render. See the claim in generate_sunroom.
        supabase.table("configurations")\
            .update({"status": "queued"})\
            .eq("id", body.session_id)\
            .neq("status", "generating")\
            .execute()

        task = generate_sunroom.delay(
            session_id=body.session_id,
            house_photo_url=body.house_photo_url,
            selected_option_ids=body.selected_options,
            box_x1=body.box_x1 or 0.0,
            box_y1=body.box_y1 or 0.0,
            box_x2=body.box_x2 or 1.0,
            box_y2=body.box_y2 or 1.0,
            wall_data=body.wall_data or "",
            wall_system=body.wall_system or "4_inch",
            roof_style=body.roof_style or "studio",
            wall_color=body.wall_color or "white",
            mount_height=body.mount_height or "",
            projection_distance=body.projection_distance or "",
            roof_only_sub_style=body.roof_only_sub_style,
            roof_only_width_in=body.roof_only_width_in or "",
            roof_only_depth_in=body.roof_only_depth_in or "",
            roof_only_wall_height_in=body.roof_only_wall_height_in or "",
            roof_only_opts=body.roof_only_opts or "",
            under_existing_shape=body.under_existing_shape,
            include_gable_wings=body.include_gable_wings if body.include_gable_wings is not None else True,
            wall_combo=body.wall_combo,
            wall_corners=body.wall_corners or "",
            screen_options=body.screen_options or "",
            render_key=body.render_key or "",
            push_token=body.push_token or "",
        )
        logger.info(f"Task enqueued: {task.id} (wall_system={body.wall_system}, roof_style={body.roof_style})")

        supabase.table("configurations")\
            .update({"task_id": task.id})\
            .eq("id", body.session_id)\
            .neq("status", "generating")\
            .execute()
        logger.info(f"Task enqueued: {task.id}")

        return {
            "session_id": body.session_id,
            "status": "queued",
            "message": "Generation started. Poll /sessions/{session_id} for status."
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Failed to enqueue task: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to queue generation job")


@router.post("/preview")
def preview_composite(
    body: GenerateRequest,
    me: Identity = Depends(require_identity),
    _rl: None = Depends(rate_limit(GENERATE_MAX_PER_WINDOW * 3, GENERATE_WINDOW_SECONDS, "preview")),
):
    """3D composite only — no AI, no credits, no session row touched.

    Lets the salesperson confirm the configured structure sits correctly on the
    house BEFORE spending a generation. Synchronous (a few seconds) so the client
    just awaits the URL — no Celery, no polling. Rate limit is looser than
    /generate because this costs nothing but renderer time.
    """
    charge_daily(me, "preview")
    try:
        result = render_composite_preview(
            house_photo_url=body.house_photo_url,
            box_x1=body.box_x1 or 0.0,
            box_y1=body.box_y1 or 0.0,
            box_x2=body.box_x2 or 1.0,
            box_y2=body.box_y2 or 1.0,
            wall_corners=body.wall_corners or "",
            wall_data=body.wall_data or "",
            wall_system=body.wall_system or "4_inch",
            roof_style=body.roof_style or "studio",
            wall_color=body.wall_color or "white",
            mount_height=body.mount_height or "",
            projection_distance=body.projection_distance or "",
            include_gable_wings=(
                body.include_gable_wings if body.include_gable_wings is not None else True
            ),
            wall_combo=body.wall_combo,
            screen_options=body.screen_options or "",
            roof_only_sub_style=body.roof_only_sub_style,
            roof_only_width_in=body.roof_only_width_in or "",
            roof_only_depth_in=body.roof_only_depth_in or "",
            roof_only_wall_height_in=body.roof_only_wall_height_in or "",
            roof_only_opts=body.roof_only_opts or "",
        )
        return result
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Preview render failed: {e}")
        # The exception text can name internal hosts; it goes to the log, and
        # the app shows its own wording for any 5xx (preview.tsx), so a fixed
        # message here changes nothing a rep sees.
        raise HTTPException(status_code=502, detail="3D preview failed")


@router.post("/scene")
def scene(
    body: GenerateRequest,
    me: Identity = Depends(require_identity),
    _rl: None = Depends(rate_limit(GENERATE_MAX_PER_WINDOW * 6, GENERATE_WINDOW_SECONDS, "scene")),
):
    """The 3D VIEWER's scene — the structure, solved, with no image rendered.

    No Chrome, no AI, no credits, no row touched: the renderer splits the camera
    solve out of its render path, so this is a few milliseconds of linear
    algebra. The rate limit is looser than /preview for that reason — a rep
    opening the viewer twice costs nothing.

    Same _render_payload the composite is built from, so what the rep rotates is
    the structure that would actually be rendered.
    """
    try:
        return render_scene_payload(
            house_photo_url=body.house_photo_url,
            box_x1=body.box_x1, box_y1=body.box_y1,
            box_x2=body.box_x2, box_y2=body.box_y2,
            wall_corners=body.wall_corners,
            wall_data=body.wall_data,
            wall_system=body.wall_system,
            roof_style=body.roof_style,
            wall_color=body.wall_color,
            mount_height=body.mount_height,
            projection_distance=body.projection_distance,
            include_gable_wings=(
                body.include_gable_wings if body.include_gable_wings is not None else True
            ),
            wall_combo=body.wall_combo,
            screen_options=body.screen_options,
            roof_only_sub_style=body.roof_only_sub_style,
            roof_only_width_in=body.roof_only_width_in,
            roof_only_depth_in=body.roof_only_depth_in,
            roof_only_wall_height_in=body.roof_only_wall_height_in,
            roof_only_opts=body.roof_only_opts,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Scene solve failed: {e}")
        raise HTTPException(status_code=502, detail="3D scene failed")


@router.get("/scene.html")
def scene_html(me: Identity = Depends(require_identity)):
    """The viewer page, relayed from the renderer.

    Authenticated like everything else, and the app fetches it rather than
    pointing an iframe at it — an iframe carries no Authorization header, and
    the alternative was a public static route. The page holds no customer data;
    the scene it draws arrives separately from POST /scene.
    """
    try:
        return Response(content=render_scene_html(), media_type="text/html")
    except Exception as e:
        logger.error(f"Scene page relay failed: {e}")
        raise HTTPException(status_code=502, detail="3D viewer unavailable")


class RefineRequest(BaseModel):
    session_id: str
    request: str
    source_render_url: Optional[str] = None


@router.post("/refine")
def refine(
    body: RefineRequest,
    me: Identity = Depends(require_identity),
    _rl: None = Depends(rate_limit(GENERATE_MAX_PER_WINDOW, GENERATE_WINDOW_SECONDS, "refine")),
):
    """Queue a follow-up edit of an existing render, in the salesperson's words.

    ASYNC (Celery + polling), like /generate rather than /preview: the edit is a
    full image-model call at ~128s, and a held-open request that long is lost to a
    phone locking or a sleeping tab while the work completes invisibly. Returns
    immediately; the client polls /generate/refine/status/{session_id}.

    Rate-limited on the same budget as /generate — it spends the same credits.
    """
    validate_uuid(body.session_id)
    text = (body.request or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Describe the change you want")
    if len(text) > 300:
        raise HTTPException(
            status_code=400, detail="Keep the change request under 300 characters"
        )
    load_owned_session(body.session_id, me, "id")
    charge_daily(me, "ai")

    try:
        refine_render_task.delay(body.session_id, text, body.source_render_url)
        return {"status": "queued", "session_id": body.session_id}
    except Exception as e:
        logger.error(f"Could not queue refine: {e}")
        raise HTTPException(status_code=500, detail="Could not queue the change")


@router.get("/refine/status/{session_id}")
def refine_status(
    session_id: str,
    me: Identity = Depends(require_identity),
):
    """Poll a queued change request. Mirrors /generate/status' shape so the
    frontend can reuse the same polling pattern.

    `refine_status` is "working" | "complete" | "failed" (absent = never run).
    render_urls always comes back as a list so the gallery can just render it.
    """
    validate_uuid(session_id)
    try:
        try:
            row = load_owned_session(
                session_id, me,
                "id, refine_status, refine_error, render_url, render_urls",
            )
        except HTTPException:
            raise
        except Exception:
            # refine_status/refine_error not migrated yet — degrade to the renders
            row = load_owned_session(session_id, me, "id, render_url, render_urls")
        urls = row.get("render_urls")
        if not urls:
            single = row.get("render_url")
            urls = [single] if single else []
        return {
            "session_id": row["id"],
            "refine_status": row.get("refine_status"),
            "error": row.get("refine_error"),
            "render_url": row.get("render_url"),
            "render_urls": urls,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Refine status failed: {e}")
        raise HTTPException(status_code=500, detail="Could not read change status")


@router.get("/status/{session_id}")
def get_generation_status(
    session_id: str,
    me: Identity = Depends(require_identity),
):
    validate_uuid(session_id)

    try:
        # Try to include render_urls (parallel variations); fall back gracefully
        # if the column hasn't been migrated yet.
        # The ownership check rides along on the query this route already ran —
        # it is polled every 4 seconds, so it must not become two round trips.
        try:
            session = load_owned_session(
                session_id, me, "id, status, render_url, render_urls"
            )
        except HTTPException:
            raise
        except Exception:
            session = load_owned_session(session_id, me, "id, status, render_url")
        # Always hand back a list: the migrated array if present, else the single
        # render_url wrapped, else empty. The frontend renders whatever it gets.
        render_urls = session.get("render_urls")
        if not render_urls:
            single = session.get("render_url")
            render_urls = [single] if single else []
        return {
            "session_id": session["id"],
            "status": session["status"],
            "render_url": session.get("render_url"),
            "render_urls": render_urls,
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Status check error: {str(e)}")
        raise HTTPException(status_code=500, detail="Could not read the render status")
    
@router.post("/cancel/{session_id}")
def cancel_generation(
    session_id: str,
    me: Identity = Depends(require_identity),
):
    validate_uuid(session_id)
    try:
        # Fetch the task_id
        session = load_owned_session(session_id, me, "task_id, status")
        task_id = session.get("task_id")
        status = session.get("status")

        # Only cancel if still in progress
        if status not in ("queued", "generating"):
            return {"cancelled": False, "reason": f"Status is already {status}"}

        # Revoke the Celery task — terminate=True kills it if already running
        if task_id:
            celery_app.control.revoke(task_id, terminate=True, signal="SIGTERM")
            logger.info(f"Revoked task {task_id} for session {session_id}")

        # Update status
        # Put the price and size columns back to the design that actually
        # exists. generate.tsx writes them BEFORE the pipeline runs, so a
        # cancelled generation otherwise leaves the home card and the customer's
        # share page quoting a render nobody ever produced. The edited
        # draft_state stays: it is the work the rep is about to retry.
        cancel_patch = {"status": "cancelled"}
        try:
            prev = load_owned_session(session_id, me, "checkpoints, active_checkpoint")
            cancel_patch.update(cp.rollback_live_price(prev))
        except Exception as roll_err:
            logger.warning(f"[{session_id}] could not roll back live columns: {roll_err}")
        supabase.table("configurations").update(cancel_patch).eq(
            "id", session_id
        ).execute()

        return {"cancelled": True, "session_id": session_id}

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Cancel error: {str(e)}")
        raise HTTPException(status_code=500, detail="Could not cancel the render")