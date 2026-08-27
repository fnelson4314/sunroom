from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import Optional, List, Dict, Any
from app.config import validate_uuid
from app.database import supabase
from app.auth import require_api_key
from app import checkpoints as cp
import logging

router = APIRouter()
logger = logging.getLogger(__name__)


# ─── Request models ───────────────────────────────────────────────────────────

class CreateSessionRequest(BaseModel):
    product_line_id: str
    selected_options: List[str]
    width_ft: Optional[float] = None
    depth_ft: Optional[float] = None
    height_ft: Optional[float] = None
    total_price: Optional[float] = None
    customer_name: Optional[str] = None
    customer_email: Optional[str] = None
    salesperson_id: Optional[str] = None
    notes: Optional[str] = None
    house_photo_url: Optional[str] = None

    class Config:
        extra = "forbid"


class UpdateSessionRequest(BaseModel):
    render_url: Optional[str] = None
    house_photo_url: Optional[str] = None
    status: Optional[str] = None
    total_price: Optional[float] = None
    notes: Optional[str] = None
    width_ft: Optional[float] = None
    depth_ft: Optional[float] = None
    height_ft: Optional[float] = None

    class Config:
        extra = "forbid"


class SaveDraftRequest(BaseModel):
    session_name: str
    salesperson_id: str
    draft_state: Dict[str, Any]

    class Config:
        extra = "forbid"


class RenameCheckpointRequest(BaseModel):
    label: str

    class Config:
        extra = "forbid"


class UpdateDraftRequest(BaseModel):
    session_name: Optional[str] = None
    draft_state: Optional[Dict[str, Any]] = None

    class Config:
        extra = "forbid"


# ─── Draft routes FIRST — before /{session_id} to avoid route shadowing ──────

@router.post("/draft/save")
def save_draft(body: SaveDraftRequest):
    """Create a new saved draft with full wizard state."""
    try:
        result = supabase.table("configurations").insert({
            "status": "saved_draft",
            "session_name": body.session_name,
            "salesperson_id": body.salesperson_id,
            "draft_state": body.draft_state,
            "customer_name": body.draft_state.get("customerName"),
            "customer_email": body.draft_state.get("customerEmail"),
        }).execute()

        if not result.data:
            raise HTTPException(status_code=500, detail="Failed to save draft")

        session = result.data[0]
        logger.info(f"Draft saved: {session['id']} — {body.session_name}")
        return {"id": session["id"], "status": "saved_draft", "session_name": body.session_name}

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Save draft error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.patch("/draft/save/{session_id}")
def update_draft(session_id: str, body: UpdateDraftRequest):
    """Update an existing saved draft."""
    validate_uuid(session_id)
    try:
        updates: Dict[str, Any] = {}
        if body.session_name is not None:
            updates["session_name"] = body.session_name
        if body.draft_state is not None:
            updates["draft_state"] = body.draft_state
            updates["customer_name"] = body.draft_state.get("customerName")
            updates["customer_email"] = body.draft_state.get("customerEmail")

        if not updates:
            raise HTTPException(status_code=400, detail="No fields to update")

        # No status filter — draft_state must stay editable after the row becomes
        # a completed session (Tweak → change → regenerate), same reason as
        # load_draft above. The old status="saved_draft" filter silently dropped
        # config edits made on an already-generated design.
        result = supabase.table("configurations")\
            .update(updates)\
            .eq("id", session_id)\
            .execute()

        if not result.data:
            raise HTTPException(status_code=404, detail="Draft not found")

        return {"id": session_id, "status": result.data[0].get("status", "saved_draft")}

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Update draft error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/draft/load/{session_id}")
def load_draft(session_id: str):
    """Load a saved draft to resume configuration."""
    validate_uuid(session_id)
    try:
        # No status filter: a design's full config (draft_state) now lives on the
        # SAME row that becomes the completed session (status "complete"), so
        # "Tweak"/"Edit Configuration" must load draft_state regardless of status.
        # Filtering to status="saved_draft" (the old behaviour) 404'd after
        # generation and reset the configurator to step 1 with nothing restored.
        result = supabase.table("configurations")\
            .select("id, session_name, draft_state, created_at, salesperson_id")\
            .eq("id", session_id)\
            .execute()

        if not result.data:
            raise HTTPException(status_code=404, detail="Draft not found")

        return result.data[0]

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Load draft error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


# ─── Checkpoints ──────────────────────────────────────────────────────────────
# Restore points inside one session. See app/checkpoints.py for the shape and
# for why the live columns always mirror the active checkpoint.
#
# These are declared BEFORE the catch-all "/{session_id}" routes below: FastAPI
# matches in declaration order, so a later "/{session_id}" would swallow
# "/<id>/checkpoints" and try to parse "checkpoints" as a uuid.


def _load_row(session_id: str) -> Dict[str, Any]:
    result = supabase.table("configurations").select("*").eq("id", session_id).execute()
    if not result.data:
        raise HTTPException(status_code=404, detail="Session not found")
    return result.data[0]


@router.post("/{session_id}/checkpoints")
def create_checkpoint(
    session_id: str,
    key: str = Depends(require_api_key),
):
    """Materialize the row's CURRENT live state as its first checkpoint.

    Only for sessions that predate the feature: they hold a render and the config
    that produced it, but no checkpoint, so the next regeneration would destroy
    the pair one last time. The frontend calls this when it opens such a session
    — that is the last moment the two are still known to belong together, since a
    single tweak in the configurator breaks the pairing with no way to detect it.

    Idempotent: refuses to add a second one, so a double-mount or a retry cannot
    fill the list with duplicates of the same design.
    """
    validate_uuid(session_id)
    try:
        row = _load_row(session_id)
        existing = cp.normalize(row.get("checkpoints"))
        if existing:
            return {"checkpoints": existing, "active_checkpoint": row.get("active_checkpoint"), "created": False}
        if not cp.urls_of(row):
            # Nothing rendered yet — there is no design here worth restoring.
            return {"checkpoints": [], "active_checkpoint": None, "created": False}

        entry = cp.make_entry(row, existing)
        try:
            supabase.table("configurations")\
                .update({"checkpoints": [entry], "active_checkpoint": entry["id"]})\
                .eq("id", session_id).execute()
        except Exception as col_err:
            # Columns not migrated yet. Answer "no checkpoints" rather than 500:
            # the editor calls this on every load, and a session's history is
            # never worth blocking the render it belongs to.
            logger.warning(
                f"Could not write checkpoints ({col_err}) — run the migration: "
                f"ALTER TABLE configurations ADD COLUMN checkpoints jsonb, "
                f"ADD COLUMN active_checkpoint text;"
            )
            return {"checkpoints": [], "active_checkpoint": None, "created": False}
        return {"checkpoints": [entry], "active_checkpoint": entry["id"], "created": True}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Create checkpoint error: {str(e)}")
        raise HTTPException(status_code=500, detail="An internal error occurred")


@router.post("/{session_id}/checkpoints/{checkpoint_id}/activate")
def activate_checkpoint(
    session_id: str,
    checkpoint_id: str,
    key: str = Depends(require_api_key),
):
    """Make one checkpoint the live design again.

    Copies its config, renders and price back onto the row's live columns. Every
    screen reads those, so the quote, the PDF, the session card and the
    configurator all follow with no changes of their own.

    This OVERWRITES draft_state, which is the point — a switch that restored only
    the picture would leave the quote pricing a configuration that is not the one
    on screen. A config edited since the last generation and never regenerated is
    in no checkpoint and is lost here; the frontend confirms before calling.
    """
    validate_uuid(session_id)
    try:
        row = _load_row(session_id)
        entries = cp.normalize(row.get("checkpoints"))
        entry = cp.find(entries, checkpoint_id)
        if entry is None:
            raise HTTPException(status_code=404, detail="Checkpoint not found")

        patch = cp.activate_patch(entry)
        supabase.table("configurations").update(patch).eq("id", session_id).execute()
        return {
            "active_checkpoint": patch["active_checkpoint"],
            "render_url": patch["render_url"],
            "render_urls": patch["render_urls"],
            "total_price": patch["total_price"],
            "checkpoints": entries,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Activate checkpoint error: {str(e)}")
        raise HTTPException(status_code=500, detail="An internal error occurred")


@router.patch("/{session_id}/checkpoints/{checkpoint_id}")
def rename_checkpoint(
    session_id: str,
    checkpoint_id: str,
    body: RenameCheckpointRequest,
    key: str = Depends(require_api_key),
):
    """Give a checkpoint a name a customer would recognise ("With gable")."""
    validate_uuid(session_id)
    label = (body.label or "").strip()[:60]
    if not label:
        raise HTTPException(status_code=400, detail="Label cannot be empty")
    try:
        row = _load_row(session_id)
        entries = cp.normalize(row.get("checkpoints"))
        if cp.find(entries, checkpoint_id) is None:
            raise HTTPException(status_code=404, detail="Checkpoint not found")

        entries = cp.sync_after_rename(entries, checkpoint_id, label)
        supabase.table("configurations")\
            .update({"checkpoints": entries})\
            .eq("id", session_id).execute()
        return {"checkpoints": entries}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Rename checkpoint error: {str(e)}")
        raise HTTPException(status_code=500, detail="An internal error occurred")


# ─── Standard session routes ──────────────────────────────────────────────────

@router.post("/")
def create_session(
    body: CreateSessionRequest,
    key: str = Depends(require_api_key),
):
    try:
        result = supabase.table("configurations").insert({
            "product_line_id": body.product_line_id,
            "selected_options": body.selected_options,
            "width_ft": body.width_ft,
            "depth_ft": body.depth_ft,
            "height_ft": body.height_ft,
            "total_price": body.total_price,
            "customer_name": body.customer_name,
            "customer_email": body.customer_email,
            "salesperson_id": body.salesperson_id,
            "notes": body.notes,
            "house_photo_url": body.house_photo_url,
            "status": "draft",
        }).execute()
        return result.data[0]
    except Exception as e:
        logger.error(f"Error in create_session: {str(e)}")
        raise HTTPException(status_code=500, detail="An internal error occurred")


@router.get("/salesperson/{salesperson_id}")
def get_sessions_by_salesperson(
    salesperson_id: str,
    key: str = Depends(require_api_key),
):
    try:
        result = supabase.table("configurations")\
            .select("id, status, render_url, customer_name, session_name, total_price, width_ft, depth_ft, created_at, salesperson_id")\
            .eq("salesperson_id", salesperson_id)\
            .order("created_at", desc=True)\
            .execute()
        return result.data
    except Exception as e:
        logger.error(f"Error in get_sessions_by_salesperson: {str(e)}")
        raise HTTPException(status_code=500, detail="An internal error occurred")


@router.get("/{session_id}")
def get_session(
    session_id: str,
    key: str = Depends(require_api_key),
):
    validate_uuid(session_id)
    try:
        result = supabase.table("configurations")\
            .select("*")\
            .eq("id", session_id)\
            .execute()

        if not result.data:
            raise HTTPException(status_code=404, detail="Session not found")

        return result.data[0]
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error in get_session: {str(e)}")
        raise HTTPException(status_code=500, detail="An internal error occurred")


@router.patch("/{session_id}")
def update_session(
    session_id: str,
    body: UpdateSessionRequest,
    key: str = Depends(require_api_key),
):
    validate_uuid(session_id)
    try:
        update_data = body.dict(exclude_none=True)
        if not update_data:
            raise HTTPException(status_code=400, detail="No fields to update")

        result = supabase.table("configurations")\
            .update(update_data)\
            .eq("id", session_id)\
            .execute()
        return result.data[0]
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error in update_session: {str(e)}")
        raise HTTPException(status_code=500, detail="An internal error occurred")


@router.delete("/{session_id}")
def delete_session(session_id: str):
    validate_uuid(session_id)
    try:
        result = supabase.table("configurations")\
            .delete()\
            .eq("id", session_id)\
            .execute()
        if not result.data:
            raise HTTPException(status_code=404, detail="Session not found")
        return {"deleted": session_id}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Delete error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))