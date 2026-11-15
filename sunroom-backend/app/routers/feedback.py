"""Rep feedback: bug reports, changes to a feature, new feature ideas.

Any signed-in rep can SUBMIT; only an admin can read or decide (today that is
the owner's account alone). Who sent it comes from the verified token, never
from the request body, so a report cannot be filed under someone else's name.

The text is a rep's free writing and it ends up in front of an agent once
approved. It is DATA, never instructions: nothing here acts on it, and the
approve step is a human rewriting it into the prompt that is actually used.
"""
import json
import logging
from datetime import datetime, timezone
from typing import Any, Dict, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from app.auth import Identity, require_admin, require_identity
from app.database import supabase

router = APIRouter()
logger = logging.getLogger(__name__)

MAX_CONTEXT_BYTES = 4000  # screen, app version, viewport: never a photo


class FeedbackIn(BaseModel):
    kind: Literal["bug", "change", "feature"]
    description: str = Field(..., min_length=3, max_length=4000)
    session_id: Optional[UUID] = None
    context: Optional[Dict[str, Any]] = None

    @field_validator("context")
    @classmethod
    def small_context(cls, v):
        if v is not None and len(json.dumps(v)) > MAX_CONTEXT_BYTES:
            raise ValueError("context too large")
        return v


class FeedbackPatch(BaseModel):
    prompt: Optional[str] = Field(None, max_length=8000)
    status: Optional[Literal["new", "approved", "denied", "done"]] = None


@router.post("/")
def submit_feedback(body: FeedbackIn, me: Identity = Depends(require_identity)):
    row = {
        "kind": body.kind,
        "description": body.description.strip(),
        # EMPTY on purpose (security audit 2026-11, M-6): an approved prompt goes to
        # an agent with build access, so it must be words the OWNER wrote or
        # chose, never the rep's text by default. The dashboard will not approve
        # an empty prompt.
        "prompt": "",
        "submitter_id": me.salesperson_id,
        "submitter_email": me.email,
        "submitter_name": me.display_name,
        "session_id": str(body.session_id) if body.session_id else None,
        "context": body.context,
    }
    try:
        res = supabase.table("feedback").insert(row).execute()
        return {"id": res.data[0]["id"]}
    except Exception as e:
        logger.error(f"feedback submit failed: {e}")
        raise HTTPException(status_code=500, detail="Could not send your feedback")


@router.get("/")
def list_feedback(_: Identity = Depends(require_admin)):
    try:
        return (supabase.table("feedback").select("*")
                .order("created_at", desc=True).limit(500).execute().data)
    except Exception as e:
        logger.error(f"feedback list failed: {e}")
        raise HTTPException(status_code=500, detail="Could not load feedback")


@router.patch("/{feedback_id}")
def update_feedback(feedback_id: UUID, body: FeedbackPatch,
                    _: Identity = Depends(require_admin)):
    patch = body.model_dump(exclude_none=True)
    if not patch:
        raise HTTPException(status_code=400, detail="Nothing to change")
    if patch.get("status") == "approved":
        current = (supabase.table("feedback").select("prompt").eq("id", str(feedback_id))
                   .limit(1).execute().data or [{}])[0].get("prompt")
        if not (patch.get("prompt") or current or "").strip():
            raise HTTPException(status_code=400, detail="Write the prompt before approving")
    if "status" in patch:
        patch["decided_at"] = (None if patch["status"] == "new"
                               else datetime.now(timezone.utc).isoformat())
    try:
        res = (supabase.table("feedback").update(patch)
               .eq("id", str(feedback_id)).execute())
    except Exception as e:
        logger.error(f"feedback update failed: {e}")
        raise HTTPException(status_code=500, detail="Could not save")
    if not res.data:
        raise HTTPException(status_code=404, detail="Not found")
    return res.data[0]
