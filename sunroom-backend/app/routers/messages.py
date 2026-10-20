"""Chat between a rep at an appointment and the managers watching it.

One thread per session. A message is TO THE REP when someone other than the
session's owner sent it, otherwise it is to the managers (any admin). Unread is
a single read_at: one admin reading a rep's reply clears it for every admin,
which is right while the owner's is the only admin account.

Who sent it comes from the verified token, never the body, and every route
goes through load_owned_session, so a rep can only reach their own threads and
an admin can reach all of them. The text is data: nothing here acts on it.
"""
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.auth import Identity, load_owned_session, require_identity
from app.config import validate_uuid
from app.database import supabase

router = APIRouter()
logger = logging.getLogger(__name__)

_COLS = "id, created_at, session_id, sender_id, sender_name, to_rep, body, read_at"


class MessageIn(BaseModel):
    body: str = Field(..., min_length=1, max_length=2000)


def _addressed_to(me: Identity, owner: Optional[str]) -> Optional[bool]:
    """Which direction of a thread is mine to read: True = messages to the rep,
    False = messages to the managers, None = neither."""
    if owner == me.salesperson_id:
        return True
    return False if me.is_admin else None


@router.get("/unread")
def unread(me: Identity = Depends(require_identity)) -> List[Dict[str, Any]]:
    """Threads with something unread for me, newest first."""
    try:
        rows = (supabase.table("session_messages").select(_COLS + ", rep_id")
                .is_("read_at", "null").eq("to_rep", True)
                .eq("rep_id", me.salesperson_id).neq("sender_id", me.salesperson_id)
                .execute().data or [])
        if me.is_admin:
            rows += (supabase.table("session_messages").select(_COLS + ", rep_id")
                     .is_("read_at", "null").eq("to_rep", False)
                     .neq("sender_id", me.salesperson_id).execute().data or [])
    except Exception as e:
        logger.warning(f"unread messages failed: {e}")
        return []
    threads: Dict[str, Dict[str, Any]] = {}
    for m in sorted(rows, key=lambda r: r["created_at"]):
        t = threads.setdefault(m["session_id"], {"session_id": m["session_id"], "count": 0})
        t["count"] += 1
        t["last_body"] = m["body"][:140]
        t["last_at"] = m["created_at"]
        t["last_sender"] = m.get("sender_name") or ""
    if threads:
        names = (supabase.table("configurations")
                 .select("id, session_name, customer_name, salesperson_name")
                 .in_("id", list(threads)).execute().data or [])
        for n in names:
            threads[n["id"]].update(session_name=n.get("session_name"),
                                    customer_name=n.get("customer_name"),
                                    rep_name=n.get("salesperson_name"))
    return sorted(threads.values(), key=lambda t: t["last_at"], reverse=True)


@router.get("/{session_id}")
def thread(session_id: str, me: Identity = Depends(require_identity)):
    validate_uuid(session_id)
    load_owned_session(session_id, me, "id")
    rows = (supabase.table("session_messages").select(_COLS)
            .eq("session_id", session_id).order("created_at").limit(500)
            .execute().data or [])
    for r in rows:
        r["mine"] = r.get("sender_id") == me.salesperson_id
    return rows


@router.post("/{session_id}")
def send(session_id: str, body: MessageIn, me: Identity = Depends(require_identity)):
    validate_uuid(session_id)
    row = load_owned_session(session_id, me, "id")
    owner = row.get("salesperson_id")
    text = body.body.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Empty message")
    res = supabase.table("session_messages").insert({
        "session_id": session_id,
        "rep_id": owner,
        "sender_id": me.salesperson_id,
        "sender_name": me.display_name or me.email or "",
        "to_rep": owner != me.salesperson_id,
        "body": text,
    }).execute()
    return res.data[0]


@router.post("/{session_id}/read")
def mark_read(session_id: str, me: Identity = Depends(require_identity)):
    validate_uuid(session_id)
    row = load_owned_session(session_id, me, "id")
    direction = _addressed_to(me, row.get("salesperson_id"))
    if direction is None:
        return {"ok": True}
    (supabase.table("session_messages")
     .update({"read_at": datetime.now(timezone.utc).isoformat()})
     .eq("session_id", session_id).eq("to_rep", direction)
     .neq("sender_id", me.salesperson_id).is_("read_at", "null").execute())
    return {"ok": True}
