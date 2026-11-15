from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import Optional, List, Dict, Any
from app.config import validate_uuid
from app.database import supabase
from app.auth import (
    Identity,
    load_owned_session,
    require_admin,
    require_identity,
)
from app import checkpoints as cp
import logging

router = APIRouter()
logger = logging.getLogger(__name__)


# ─── Request models ───────────────────────────────────────────────────────────

class CreateSessionRequest(BaseModel):
    # Optional because ROOF ONLY has no product line — the product line IS the
    # wall system, and a patio cover has no walls (Step 1 hides the picker and
    # generateBlockers stops requiring it). Required, it 422'd every roof-only
    # generate that reached this insert, which since previewing stopped creating
    # a row is the normal path: Configure -> Preview -> Generate has no draft to
    # PATCH, so this is what runs. The column is already nullable and 60 rows
    # store NULL in it.
    product_line_id: Optional[str] = None
    selected_options: List[str]
    width_ft: Optional[float] = None
    depth_ft: Optional[float] = None
    height_ft: Optional[float] = None
    total_price: Optional[float] = None
    customer_name: Optional[str] = None
    customer_email: Optional[str] = None
    # NO salesperson_id. It is derived from the verified identity and never from
    # the payload — a client that can name its own owner can claim anyone's rows
    # or plant one in someone else's list. Both models are extra="forbid", so the
    # frontend must stop sending it in the same change.
    notes: Optional[str] = None
    house_photo_url: Optional[str] = None
    # The full wizard state. Generating is now the FIRST thing that writes a row
    # for a design (previewing no longer does, and the flow menu no longer does),
    # so this insert has to carry the configuration or the finished session would
    # reopen blank — the exact failure the "update the draft row instead of
    # inserting a bare new one" note on the generate screen describes.
    draft_state: Optional[Dict[str, Any]] = None

    class Config:
        extra = "forbid"


class UpdateSessionRequest(BaseModel):
    render_url: Optional[str] = None
    # Archive, not delete. `status` is the GENERATION state machine (draft /
    # saved_draft / queued / generating / complete / failed) — putting "put this
    # away" in there would make a shelved session indistinguishable from an
    # unfinished one, and the row still has to keep whichever status it earned.
    archived: Optional[bool] = None
    # The quote screen's manual sales inputs (discount %s, deposit). Their own
    # column, NOT draft_state: that object is rewritten wholesale by the
    # configurator's auto-save, which has already destroyed two sessions.
    quote_inputs: Optional[Dict[str, Any]] = None
    # Where the DEAL stands (quoted / sent / won / lost) and the rep's private
    # note about it. `deal_note` is not `notes`: that one prints on the
    # customer's quote PDF.
    deal_status: Optional[str] = None
    # The recomputed quote total. The quote screen rebuilds the price from the
    # row's own draft_state (a stored total can predate a pricing fix), and this
    # is how that correction reaches the home card and the PDF instead of living
    # only on screen.
    total_price: Optional[float] = None
    deal_note: Optional[str] = None
    house_photo_url: Optional[str] = None
    # NO `status`: it is the generation state machine and only the server moves
    # it (security audit 2026-11, L-4). Nothing in the app ever sent it.
    notes: Optional[str] = None
    width_ft: Optional[float] = None
    depth_ft: Optional[float] = None
    height_ft: Optional[float] = None
    # [{url, at}]: the photos taken beyond the main one. The whole list is sent
    # each time (only the rep's device writes it).
    extra_photos: Optional[List[Dict[str, Any]]] = None
    # The camera screen as the rep saw it at Confirm (Print all).
    capture_image_url: Optional[str] = None

    class Config:
        extra = "forbid"


class SaveDraftRequest(BaseModel):
    session_name: str
    # NO salesperson_id — see CreateSessionRequest.
    draft_state: Dict[str, Any]
    # The house photo, uploaded to Storage. Its OWN column, not draft_state:
    # a draft used to carry only `_meta.photoUri`, which is the capturing
    # DEVICE's local uri (file:// in Paths.cache on a phone, a data:/blob: url
    # on web). That is meaningless on anyone else's device, so a draft opened by
    # a second rep showed no photo at all, and it goes stale on the same device
    # too once the OS empties the cache directory.
    house_photo_url: Optional[str] = None
    # True when the camera made this row the moment the main photo was taken,
    # so a manager can watch from the start. Not a save the rep asked for:
    # cleared by an explicit save (UpdateDraftRequest.confirm) or a generate,
    # and Home's "Discard & leave" deletes a row that still carries it.
    auto_created: Optional[bool] = None

    class Config:
        extra = "forbid"


class RenameCheckpointRequest(BaseModel):
    label: str

    class Config:
        extra = "forbid"


class UpdateDraftRequest(BaseModel):
    session_name: Optional[str] = None
    draft_state: Optional[Dict[str, Any]] = None
    # Only the TOP-LEVEL KEYS that changed, merged into the row's own
    # draft_state here. A whole draft_state from a second editor (another tab,
    # a manager on Override) rolled back fields it never touched (QA
    # 2026-10-29, finding 14). Ignored when draft_state is also sent.
    draft_patch: Optional[Dict[str, Any]] = None
    # See SaveDraftRequest.
    house_photo_url: Optional[str] = None
    # The rep pressed Save: the row stops being a live auto-created one.
    confirm: Optional[bool] = None

    class Config:
        extra = "forbid"


def _insert_configuration(row: Dict[str, Any]):
    """Insert a configurations row, stamping WHO MADE IT.

    `salesperson_name` is written HERE and nowhere else, from the verified
    token, because it is a record of who did the session rather than a live
    lookup of anyone's current name. Three things follow from that and all
    three are the point:

      - An ADMIN opening a rep's session sees the rep's name on the contract,
        not their own. That is the bug this closes (user, 2026-09-19: "the
        champion rep ... is who the session belongs to and who did the
        session").
      - It survives the rep renaming their account, or leaving. A contract for
        a job done last year should still name who did it.
      - It costs nothing at export time, which matters more here than
        anywhere: the contract is produced in a driveway with no signal, and a
        name that needs a network call is a blank line.

    No UPDATE path ever writes it, so nothing downstream can overwrite the
    record with whoever happens to be looking at the row.

    The column is newer than the table, so a database that has not run the
    migration retries without it rather than failing the insert — the same
    graceful degradation `archived`, `render_urls` and `checkpoints` use. This
    is session CREATE; 500ing it would take the whole app down over a contract
    field.
    """
    try:
        return supabase.table("configurations").insert(row).execute()
    except Exception:
        if "salesperson_name" not in row:
            raise
        logger.warning(
            "configurations.salesperson_name is missing — run the migration; "
            "the contract's Champion Rep line will fall back to the signed-in rep"
        )
        return supabase.table("configurations").insert(
            {k: v for k, v in row.items() if k != "salesperson_name"}
        ).execute()


# ─── Draft routes FIRST — before /{session_id} to avoid route shadowing ──────

@router.post("/draft/save")
def save_draft(
    body: SaveDraftRequest,
    me: Identity = Depends(require_identity),
):
    """Create a new saved draft with full wizard state."""
    try:
        row: Dict[str, Any] = {
            "status": "saved_draft",
            "session_name": body.session_name,
            "salesperson_id": me.salesperson_id,
            "salesperson_name": me.display_name,
            "draft_state": body.draft_state,
            "customer_name": body.draft_state.get("customerName"),
            "customer_email": body.draft_state.get("customerEmail"),
        }
        if body.auto_created:
            row["auto_created"] = True
        # Only when we actually have one: an offline save has no uploaded photo
        # yet, and writing null would wipe a url a later save had managed to set.
        if body.house_photo_url:
            row["house_photo_url"] = body.house_photo_url
        result = _insert_configuration(row)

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
def update_draft(
    session_id: str,
    body: UpdateDraftRequest,
    me: Identity = Depends(require_identity),
):
    """Update an existing saved draft."""
    validate_uuid(session_id)
    try:
        # Ownership FIRST: the guards below read the row, and a patch is merged
        # into it.
        owned = load_owned_session(session_id, me, "id, draft_state")
        updates: Dict[str, Any] = {}
        if body.session_name is not None:
            updates["session_name"] = body.session_name
        state = body.draft_state
        if state is None and body.draft_patch is not None:
            state = {**(owned.get("draft_state") or {}), **body.draft_patch}
        if state is not None:
            _keep_own_meta_photo(session_id, state)
            _keep_dimensioned_walls(session_id, state)
            updates["draft_state"] = state
            updates["customer_name"] = state.get("customerName")
            updates["customer_email"] = state.get("customerEmail")
        # Truthy check, not `is not None`: an auto-save that could not upload
        # (no signal) must leave an existing photo alone rather than clear it.
        own = _keep_own_photo(session_id, body.house_photo_url)
        if own:
            updates["house_photo_url"] = own
        if body.confirm:
            updates["auto_created"] = False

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
def load_draft(
    session_id: str,
    me: Identity = Depends(require_identity),
):
    """Load a saved draft to resume configuration."""
    validate_uuid(session_id)
    try:
        # No status filter: a design's full config (draft_state) now lives on the
        # SAME row that becomes the completed session (status "complete"), so
        # "Tweak"/"Edit Configuration" must load draft_state regardless of status.
        # Filtering to status="saved_draft" (the old behaviour) 404'd after
        # generation and reset the configurator to step 1 with nothing restored.
        row = load_owned_session(
            session_id,
            me,
            "id, session_name, draft_state, created_at, salesperson_id, "
            "render_url, render_urls, house_photo_url, active_checkpoint, "
            "checkpoints, total_price, auto_created, capture_image_url",
        )
        # total_price: the Home button's "Discard changes" writes the design back
        # the way it was opened, and the quote screen persists a recomputed
        # total that follows the config being discarded. The frontend reads it
        # as optional, so an API without it still discards, minus the total.
        # The render columns are here so the CONFIGURATOR can re-seed its flow
        # context. DesignSession is in-memory only, so a browser refresh on
        # /configure wipes draftId, lastRender and furthestStep; the config
        # rehydrates from draft_state but nothing told the context a render
        # EXISTS, and FlowNav gates Design on lastRender and Quote on
        # lastRender||quoteDraft. Both greyed out and the rep was stranded
        # (user, 2026-09-13). The frontend fix read these fields off this
        # response and silently did nothing, because they were never selected.
        #
        # The checkpoints ARRAY is deliberately NOT returned. Only the ACTIVE
        # checkpoint's render_key is needed — it decides the "nothing has
        # changed" vs "this replaces your render" wording — and the array is
        # enormous on any row whose render_key embeds a base64 data-uri photo:
        # 326KB on session 78c4c853, on top of a 159KB draft_state. Sending it
        # would roughly triple a response the configurator fetches on every
        # open. Derive the one string and drop the rest.
        checkpoints = row.pop("checkpoints", None) or []
        active = row.get("active_checkpoint")
        row["active_render_key"] = next(
            (
                c.get("render_key") or ""
                for c in checkpoints
                if isinstance(c, dict) and c.get("id") == active
            ),
            "",
        )
        return row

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


@router.post("/{session_id}/checkpoints")
def create_checkpoint(
    session_id: str,
    me: Identity = Depends(require_identity),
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
        row = load_owned_session(session_id, me)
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
    me: Identity = Depends(require_identity),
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
        row = load_owned_session(session_id, me)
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
            "house_photo_url": patch.get("house_photo_url"),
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
    me: Identity = Depends(require_identity),
):
    """Give a checkpoint a name a customer would recognise ("With gable")."""
    validate_uuid(session_id)
    label = (body.label or "").strip()[:60]
    if not label:
        raise HTTPException(status_code=400, detail="Label cannot be empty")
    try:
        row = load_owned_session(session_id, me)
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


@router.delete("/{session_id}/checkpoints/{checkpoint_id}")
def delete_checkpoint(
    session_id: str,
    checkpoint_id: str,
    me: Identity = Depends(require_identity),
):
    """Drop one saved version. The renders themselves stay in storage.

    Deleting the ACTIVE one re-points the row's live columns at the newest
    survivor, through the same `activate_patch` a manual switch uses — the row
    always mirrors a real checkpoint, and the frontend warns before calling.
    Deleting the only one is refused: the editor re-seeds a render-bearing row
    that has no checkpoints, so it would silently come straight back.
    """
    validate_uuid(session_id)
    try:
        row = load_owned_session(session_id, me)
        entries = cp.normalize(row.get("checkpoints"))
        if cp.find(entries, checkpoint_id) is None:
            raise HTTPException(status_code=404, detail="Checkpoint not found")

        patch = cp.delete_patch(entries, checkpoint_id, row.get("active_checkpoint"))
        if patch is None:
            raise HTTPException(
                status_code=400,
                detail="This is the only saved design. Delete the whole session instead.",
            )
        supabase.table("configurations").update(patch).eq("id", session_id).execute()
        remaining = patch["checkpoints"]
        return {
            "checkpoints": remaining,
            "active_checkpoint": patch.get("active_checkpoint", row.get("active_checkpoint")),
            "render_url": patch.get("render_url", row.get("render_url")),
            "render_urls": patch.get("render_urls", row.get("render_urls") or []),
            "total_price": patch.get("total_price", row.get("total_price")),
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Delete checkpoint error: {str(e)}")
        raise HTTPException(status_code=500, detail="An internal error occurred")


# ─── Live: presence from the rep, a watch view for managers ──────────────────
# (user, 2026-10-15: a sales manager watches an appointment as it happens.)
# Polled, not pushed: every table here is RLS-on with no policies, so the only
# reader is this backend, and a 2s poll from a manager or two is nothing.


class LiveRequest(BaseModel):
    screen: str
    step: Optional[int] = None
    furthest: Optional[int] = None
    wall: Optional[str] = None
    # Points being plotted on the camera, 0-1 photo space. Small (<= ~20).
    capture: Optional[List[List[float]]] = None

    class Config:
        extra = "forbid"


def _now_iso() -> str:
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).isoformat()


@router.post("/{session_id}/live")
def post_live(session_id: str, body: LiveRequest,
              me: Identity = Depends(require_identity)):
    """The rep's heartbeat: which screen and step they are on right now.

    Only the OWNER's device reports. An admin opening someone else's session
    would otherwise overwrite where the rep is with where the admin is.
    """
    validate_uuid(session_id)
    row = load_owned_session(session_id, me, "id")
    if row.get("salesperson_id") != me.salesperson_id:
        return {"ok": False}
    live = body.dict(exclude_none=True)
    if body.capture is not None:
        live["capture"] = body.capture[:40]
    live["at"] = _now_iso()
    supabase.table("configurations").update({"live": live}).eq("id", session_id).execute()
    return {"ok": True}


@router.get("/{session_id}/override")
def override_mark(session_id: str, me: Identity = Depends(require_identity)):
    """When a manager last overrode this design from the watch screen.

    The rep's configurator polls this every few seconds as the fallback for the
    Realtime "override" ping (2026-10-17: with the socket down the rep never
    saw the change). One jsonb path, so a poll costs bytes, not the draft.
    """
    validate_uuid(session_id)
    row = load_owned_session(session_id, me, "id, override_at:draft_state->_meta->>overrideAt")
    return {"override_at": row.get("override_at")}


_WATCH_COLUMNS = (
    "id, session_name, customer_name, salesperson_id, salesperson_name, status, "
    "draft_state, house_photo_url, render_url, render_urls, total_price, live, "
    "extra_photos, auto_created"
)


@router.get("/{session_id}/watch")
def watch_session(session_id: str, etag: Optional[str] = None,
                  me: Identity = Depends(require_admin)):
    """Everything the manager's mirror needs, in one poll. Admin only.

    `etag` is the hash this endpoint returned last time; an unchanged row comes
    back as {"unchanged": true}, so a 2s poll does not re-send a large
    draft_state to a manager on a phone connection.
    """
    import hashlib
    import json as _json
    validate_uuid(session_id)
    row = load_owned_session(session_id, me, _WATCH_COLUMNS)
    tag = hashlib.md5(_json.dumps(row, sort_keys=True, default=str).encode()).hexdigest()
    if etag == tag:
        return {"unchanged": True, "etag": tag}
    return {"etag": tag, "row": row}


# ─── Standard session routes ──────────────────────────────────────────────────

@router.post("/")
def create_session(
    body: CreateSessionRequest,
    me: Identity = Depends(require_identity),
):
    try:
        result = _insert_configuration({
            "product_line_id": body.product_line_id,
            "selected_options": body.selected_options,
            "draft_state": body.draft_state,
            "width_ft": body.width_ft,
            "depth_ft": body.depth_ft,
            "height_ft": body.height_ft,
            "total_price": body.total_price,
            "customer_name": body.customer_name,
            "customer_email": body.customer_email,
            "salesperson_id": me.salesperson_id,
            "salesperson_name": me.display_name,
            "notes": body.notes,
            "house_photo_url": body.house_photo_url,
            "status": "draft",
        })
        return result.data[0]
    except Exception as e:
        logger.error(f"Error in create_session: {str(e)}")
        raise HTTPException(status_code=500, detail="An internal error occurred")


# Columns the home list needs. `archived` is newer than the table, so the query
# falls back to the legacy set rather than 500ing the app's front door on a
# database that has not run the migration — the same graceful degradation
# render_urls and checkpoints use.
_LIST_COLUMNS_LEGACY = (
    "id, status, render_url, customer_name, session_name, total_price, "
    # house_photo_url is here so enterSavedSession can seed the photo when a
    # design is reopened from HOME. Without it that path left photoUri empty and
    # the editor's before/after slider had no "before" to show.
    "width_ft, depth_ft, created_at, salesperson_id, house_photo_url"
)
_LIST_COLUMNS = (
    _LIST_COLUMNS_LEGACY
    + ", archived, deal_status, auto_created, live, salesperson_name"
)


def _keep_dimensioned_walls(session_id: str, new_state: Dict[str, Any]) -> None:
    """A save may not blank EVERY wall of a design at once (user, 2026-10-20:
    "a lot of sessions where the walls info just got completely wiped out").

    Two customer sessions came back with A, B and C reset to the factory
    default (1 fixed pane, no width) in BOTH wall lists while every other
    answer survived -- the shape of a client that held this row's id beside
    another, fresh design's settings (see the photo guard above). When the
    wall count and ids are unchanged, a save whose walls have no width at all
    keeps the row's own walls instead, and says so in the log. A rep changing
    the wall count, or making a cover, still clears them.
    """
    if not isinstance(new_state, dict) or new_state.get("roofStyle") == "roof_only":
        return
    sized = lambda ws: any(isinstance(w, dict) and w.get("widthIn") for w in (ws or []))
    ids = lambda ws: [w.get("id") for w in (ws or []) if isinstance(w, dict)]
    new_g = new_state.get("walls")
    new_s = (new_state.get("screenRoom") or {}).get("walls")
    if not isinstance(new_g, list) or sized(new_g) or sized(new_s):
        return
    row = supabase.table("configurations").select("draft_state")        .eq("id", session_id).limit(1).execute()
    old = (row.data[0].get("draft_state") if row.data else None) or {}
    old_g = old.get("walls")
    old_s = (old.get("screenRoom") or {}).get("walls")
    if not (sized(old_g) or sized(old_s)):
        return
    if old.get("numberOfWalls") != new_state.get("numberOfWalls") or ids(old_g) != ids(new_g):
        return
    new_state["walls"] = old_g
    if isinstance(new_state.get("screenRoom"), dict) and old_s is not None:
        new_state["screenRoom"]["walls"] = old_s
    step = (new_state.get("_meta") or {}).get("step")
    logger.warning(f"kept walls on {session_id}: a save would have blanked every wall (step {step})")


def _keep_own_photo(session_id: str, url: Optional[str]) -> Optional[str]:
    """The photo to write, or None to leave the row's photo alone.

    NO TWO SESSIONS SHARE A HOUSE PHOTO (user, 2026-10-20: a session kept its
    points and showed another session's house, and it came back a minute after
    being repaired). Every upload gets its own file name, so a url another row
    already uses is ALWAYS a client holding the wrong design in memory -- a
    stale refresh copy, an old tab -- and writing it is how the photo moved.
    Refused here because there are five client paths that send the photo
    (auto-save, generate, the offline queue, discard, the live row), and this
    is the one place they all pass. The rest of the save still lands.
    """
    if not url:
        return None
    # ponytail: one lookup per save with a photo; index house_photo_url if
    # the table grows past a few thousand rows.
    other = supabase.table("configurations").select("id")        .eq("house_photo_url", url).neq("id", session_id).limit(1).execute()
    if other.data:
        logger.warning(
            f"refused house photo for {session_id}: it belongs to {other.data[0]['id']}"
        )
        return None
    return url


def _keep_own_meta_photo(session_id: str, draft_state: Dict[str, Any]) -> None:
    """Same rule for the copy inside draft_state, which generation falls back
    to. A refused one is replaced with the row's own photo."""
    meta = draft_state.get("_meta") if isinstance(draft_state, dict) else None
    if not isinstance(meta, dict) or not meta.get("photoUri"):
        return
    if str(meta["photoUri"]).startswith("http") and not _keep_own_photo(session_id, meta["photoUri"]):
        row = supabase.table("configurations").select("house_photo_url")            .eq("id", session_id).limit(1).execute()
        meta["photoUri"] = (row.data[0].get("house_photo_url") if row.data else None) or ""


def _list_sessions(salesperson_id: Optional[str] = None):
    """The one list query behind /mine and /all."""
    for cols in (_LIST_COLUMNS, _LIST_COLUMNS_LEGACY):
        try:
            q = supabase.table("configurations").select(cols)
            if salesperson_id is not None:
                q = q.eq("salesperson_id", salesperson_id)
            return q.order("created_at", desc=True).execute().data
        except Exception:
            if cols is _LIST_COLUMNS_LEGACY:
                raise
            logger.warning(
                "Session list fell back to legacy columns — run the migration"
            )
    return []


@router.get("/mine")
def get_my_sessions(me: Identity = Depends(require_identity)):
    """This caller's sessions.

    Replaces GET /sessions/salesperson/{id}, which took the id straight from the
    URL — so anyone could list anyone's sessions by guessing an id. The path
    parameter is deleted rather than validated against the token: a route whose
    parameter is ignored is a trap for whoever reads it next.

    ALWAYS filtered by the caller, admin included. An admin's normal list showing
    everybody's work would quietly break the separation this exists to provide;
    the cross-salesperson view is /sessions/all, and it is deliberate.
    """
    try:
        return _list_sessions(me.salesperson_id)
    except Exception as e:
        logger.error(f"Error in get_my_sessions: {str(e)}")
        raise HTTPException(status_code=500, detail="An internal error occurred")


@router.get("/all")
def get_all_sessions(me: Identity = Depends(require_admin)):
    """Every salesperson's sessions. Admin only (403 otherwise).

    Also the only way to see rows left on the dev id or on NULL after the switch
    to real accounts, so a missed backfill surfaces here instead of looking like
    lost data.
    """
    try:
        return _list_sessions()
    except Exception as e:
        logger.error(f"Error in get_all_sessions: {str(e)}")
        raise HTTPException(status_code=500, detail="An internal error occurred")


@router.get("/reps")
def get_rep_emails(me: Identity = Depends(require_admin)):
    """salesperson_id -> email, for the admin dashboard. Admin only.

    The session list carries ids, not names, and a scoreboard of uuids is not a
    scoreboard. Degrades to {} rather than failing: with auth off there are no
    accounts to list, and the dashboard falls back to a shortened id.

    Emails only — never the rest of the auth user record.
    """
    try:
        users = supabase.auth.admin.list_users()
        return {
            str(u.id): (u.email or "")
            for u in (users or [])
            if getattr(u, "id", None)
        }
    except Exception as e:
        logger.warning(f"Could not list rep emails: {e}")
        return {}


@router.get("/{session_id}")
def get_session(
    session_id: str,
    me: Identity = Depends(require_identity),
):
    validate_uuid(session_id)
    try:
        # Same "*" query it always ran, with the ownership check folded in.
        return load_owned_session(session_id, me)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error in get_session: {str(e)}")
        raise HTTPException(status_code=500, detail="An internal error occurred")


@router.patch("/{session_id}")
def update_session(
    session_id: str,
    body: UpdateSessionRequest,
    me: Identity = Depends(require_identity),
):
    validate_uuid(session_id)
    try:
        update_data = body.dict(exclude_none=True)
        if "house_photo_url" in update_data and not _keep_own_photo(
            session_id, update_data["house_photo_url"]
        ):
            del update_data["house_photo_url"]
        if not update_data:
            raise HTTPException(status_code=400, detail="No fields to update")

        row = load_owned_session(session_id, me)

        # Picking a render in the editor gallery is a real choice, and it has to
        # reach the ACTIVE VERSION as well as the row -- otherwise switching away
        # and back restores that version's first render and silently undoes it.
        # See checkpoints.select_render_patch for the failure this closes.
        picked = update_data.get("render_url")
        if picked:
            chosen = cp.select_render_patch(row, picked)
            if chosen is None:
                raise HTTPException(
                    status_code=400,
                    detail="That render does not belong to this session",
                )
            update_data.update(chosen)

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
def delete_session(
    session_id: str,
    me: Identity = Depends(require_identity),
):
    validate_uuid(session_id)
    try:
        # This route had NO auth dependency at all until now — anyone who could
        # reach the host could delete any session by id.
        load_owned_session(session_id, me)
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