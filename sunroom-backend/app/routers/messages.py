"""Chat between reps and the managers (any admin).

CONVERSATIONS ARE PER REP (user, 2026-12-15: "pick through all the salesmen
that are messaging you. Just like how iMessage is ... the conversations get
saved"). A conversation is every message with one rep (`rep_id`), across all of
their designs; `session_id` only says which design a message was about, and is
empty for a message sent from Home or the inbox. Deleting a design keeps its
messages (migrations/2026-12-15_conversations_push.sql).

A message is TO THE REP when someone other than the rep sent it, otherwise it
is to the managers. Unread is a single read_at: one admin reading a rep's
message clears it for every admin, which is right while the owner's is the only
admin account.

Who sent it comes from the verified token, never the body. A rep reaches only
their own conversation; an admin reaches every rep's. The text is data:
nothing here acts on it.

A rep's message to the managers sends a PHONE NOTIFICATION to every manager
device (`push_tokens`, `push_to`). Nothing is pushed to a rep: their screen is
in front of a customer (the bell stays silent, user 2026-10-15).

The per-design routes at the bottom (`/unread`, `/{session_id}`) are the
2026-10-15 API, kept for an app that has not taken the update yet.
"""
import logging
import re
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field

from app.auth import Identity, load_owned_session, require_identity
from app.config import validate_uuid
from app.database import supabase
from app.push import push_to

router = APIRouter()
logger = logging.getLogger(__name__)

_COLS = "id, created_at, session_id, sender_id, sender_name, to_rep, body, read_at"
_REP_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")


class MessageIn(BaseModel):
    body: str = Field(..., min_length=1, max_length=2000)


class ConversationMessageIn(BaseModel):
    body: str = Field(..., min_length=1, max_length=2000)
    # The design it is about, when sent from one. Must be the rep's.
    session_id: Optional[str] = None


class PushTokenIn(BaseModel):
    token: str = Field(..., min_length=10, max_length=200)
    platform: Optional[str] = Field(None, max_length=20)


def _addressed_to(me: Identity, owner: Optional[str]) -> Optional[bool]:
    """Which direction of a thread is mine to read: True = messages to the rep,
    False = messages to the managers, None = neither."""
    if owner == me.salesperson_id:
        return True
    return False if me.is_admin else None


# ─── People ─────────────────────────────────────────────────────────────────

_people_cache: Dict[str, Any] = {"at": 0.0, "people": {}}


def _people() -> Dict[str, Dict[str, Any]]:
    """Every account: id -> {name, is_admin}. Cached for a minute; {} when the
    auth admin API is unavailable (auth off in development)."""
    if time.time() - _people_cache["at"] < 60:
        return _people_cache["people"]
    out: Dict[str, Dict[str, Any]] = {}
    try:
        for u in supabase.auth.admin.list_users() or []:
            uid = str(getattr(u, "id", "") or "")
            if not uid:
                continue
            meta = getattr(u, "user_metadata", None) or {}
            name = next((str(meta[k]).strip() for k in ("display_name", "full_name", "name")
                         if isinstance(meta.get(k), str) and meta[k].strip()), "")
            if not name:
                # The inbox needs SOME name; the part before the @ is what a
                # manager would recognise. Never the whole address.
                name = (getattr(u, "email", "") or "").split("@")[0]
            role = str((getattr(u, "app_metadata", None) or {}).get("role") or "").lower()
            out[uid] = {"name": name, "is_admin": role == "admin"}
    except Exception as e:
        logger.warning(f"could not list accounts for the inbox: {e}")
        return _people_cache["people"]
    _people_cache.update(at=time.time(), people=out)
    return out


def _check_rep(rep_id: str, me: Identity) -> None:
    """404 unless this is my own conversation or I am a manager."""
    if not _REP_ID.fullmatch(rep_id or ""):
        raise HTTPException(status_code=400, detail="Bad conversation id")
    if not (me.is_admin or rep_id == me.salesperson_id):
        raise HTTPException(status_code=404, detail="Conversation not found")


def _labels(session_ids: List[str]) -> Dict[str, str]:
    """session id -> the customer's name (else the design's), for "About: ..."."""
    ids = sorted({s for s in session_ids if s})
    if not ids:
        return {}
    try:
        rows = (supabase.table("configurations").select("id, session_name, customer_name")
                .in_("id", ids).execute().data or [])
    except Exception as e:
        logger.warning(f"could not label designs: {e}")
        return {}
    return {r["id"]: (r.get("customer_name") or r.get("session_name") or "a design") for r in rows}


def _notify_managers(msg: Dict[str, Any]) -> None:
    """A phone notification on every manager device but the sender's own.
    Runs after the response; never raises."""
    try:
        people = _people()
        managers = [uid for uid, p in people.items() if p["is_admin"] and uid != msg.get("sender_id")]
        if not managers:
            return
        tokens = (supabase.table("push_tokens").select("token, salesperson_id")
                  .in_("salesperson_id", managers).execute().data or [])
        sender = (msg.get("sender_name") or people.get(msg.get("sender_id") or "", {}).get("name")
                  or "A rep")
        body = msg.get("body") or ""
        for t in tokens:
            result = push_to(t["token"], sender, body[:180],
                             {"kind": "message", "rep_id": msg.get("rep_id")})
            if result == "gone":
                supabase.table("push_tokens").delete().eq("token", t["token"]).execute()
    except Exception as e:
        logger.warning(f"could not notify managers: {e}")


def _insert(me: Identity, rep_id: str, session_id: Optional[str], text: str,
            tasks: Optional[BackgroundTasks]) -> Dict[str, Any]:
    res = supabase.table("session_messages").insert({
        "session_id": session_id,
        "rep_id": rep_id,
        "sender_id": me.salesperson_id,
        "sender_name": me.display_name or (me.email or "").split("@")[0],
        "to_rep": rep_id != me.salesperson_id,
        "body": text,
    }).execute()
    msg = res.data[0]
    if not msg.get("to_rep") and tasks is not None:
        tasks.add_task(_notify_managers, msg)
    return msg


# ─── Conversations (one per rep) ───────────────────────────────────────────


@router.get("/people")
def conversations(me: Identity = Depends(require_identity)) -> List[Dict[str, Any]]:
    """The inbox. A manager gets one row per rep, newest message first, then
    the reps they have not talked to yet (so they can start one). A rep gets
    their one conversation with the managers."""
    q = (supabase.table("session_messages")
         .select("rep_id, sender_id, sender_name, to_rep, body, created_at, read_at, session_id"))
    if not me.is_admin:
        q = q.eq("rep_id", me.salesperson_id)
    rows = q.order("created_at", desc=True).limit(2000).execute().data or []
    people = _people() if me.is_admin else {}
    convos: Dict[str, Dict[str, Any]] = {}
    for m in rows:  # newest first
        rep = m.get("rep_id")
        if not rep:
            continue
        c = convos.get(rep)
        if c is None:
            c = convos[rep] = {
                "rep_id": rep,
                "name": "",
                "last_body": (m.get("body") or "")[:140],
                "last_at": m.get("created_at"),
                "last_mine": m.get("sender_id") == me.salesperson_id,
                "last_sender": m.get("sender_name") or "",
                "unread": 0,
            }
        # Mine to read: to the rep if I am the rep, to the managers if I manage.
        mine_to_read = m.get("to_rep") if rep == me.salesperson_id else (me.is_admin and not m.get("to_rep"))
        if mine_to_read and not m.get("read_at") and m.get("sender_id") != me.salesperson_id:
            c["unread"] += 1
        if not c["name"] and m.get("sender_id") == rep and m.get("sender_name"):
            c["name"] = m["sender_name"]
    out = sorted(convos.values(), key=lambda c: c["last_at"] or "", reverse=True)
    if me.is_admin:
        for c in out:
            c["name"] = people.get(c["rep_id"], {}).get("name") or c["name"] or "Rep"
        started = set(convos)
        out += sorted(
            ({"rep_id": uid, "name": p["name"] or "Rep", "last_body": "", "last_at": None,
              "last_mine": False, "last_sender": "", "unread": 0}
             for uid, p in people.items()
             if uid not in started and uid != me.salesperson_id and not p["is_admin"]),
            key=lambda c: c["name"].lower(),
        )
    else:
        if not out:
            out = [{"rep_id": me.salesperson_id, "name": "", "last_body": "", "last_at": None,
                    "last_mine": False, "last_sender": "", "unread": 0}]
        out[0]["name"] = "Your manager"
    return out


@router.get("/people/{rep_id}")
def conversation(rep_id: str, me: Identity = Depends(require_identity)) -> Dict[str, Any]:
    """The last 300 messages with one rep, oldest first."""
    _check_rep(rep_id, me)
    rows = (supabase.table("session_messages").select(_COLS + ", rep_id")
            .eq("rep_id", rep_id).order("created_at", desc=True).limit(300)
            .execute().data or [])
    rows.reverse()
    labels = _labels([r.get("session_id") for r in rows])
    for r in rows:
        r["mine"] = r.get("sender_id") == me.salesperson_id
        r["session_label"] = labels.get(r.get("session_id") or "")
    if rep_id == me.salesperson_id:
        name = "Your manager"
    else:
        name = _people().get(rep_id, {}).get("name") or next(
            (r.get("sender_name") for r in rows if r.get("sender_id") == rep_id and r.get("sender_name")),
            "Rep")
    return {"rep_id": rep_id, "name": name, "messages": rows}


@router.post("/people/{rep_id}")
def send_to(rep_id: str, body: ConversationMessageIn,
            me: Identity = Depends(require_identity),
            tasks: BackgroundTasks = None):  # FastAPI injects it by type
    _check_rep(rep_id, me)
    text = body.body.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Empty message")
    session_id = body.session_id or None
    if session_id:
        validate_uuid(session_id)
        row = load_owned_session(session_id, me, "id")
        if str(row.get("salesperson_id") or "") != rep_id:
            raise HTTPException(status_code=400, detail="That design is not this rep's")
    msg = _insert(me, rep_id, session_id, text, tasks)
    return {**msg, "mine": True}


@router.post("/people/{rep_id}/read")
def read_conversation(rep_id: str, me: Identity = Depends(require_identity)):
    """Mark what was sent TO ME in this conversation as read."""
    _check_rep(rep_id, me)
    to_rep = rep_id == me.salesperson_id
    (supabase.table("session_messages")
     .update({"read_at": datetime.now(timezone.utc).isoformat()})
     .eq("rep_id", rep_id).eq("to_rep", to_rep)
     .neq("sender_id", me.salesperson_id).is_("read_at", "null").execute())
    return {"ok": True}


# ─── This device's notifications ───────────────────────────────────────────


@router.post("/push-token")
def save_push_token(body: PushTokenIn, me: Identity = Depends(require_identity)):
    """This device notifies the signed-in account. A token is one device, so a
    different account signing in on it takes it over."""
    if not body.token.startswith("ExponentPushToken"):
        raise HTTPException(status_code=400, detail="Not an Expo push token")
    supabase.table("push_tokens").upsert({
        "token": body.token,
        "salesperson_id": me.salesperson_id,
        "platform": body.platform,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }).execute()
    return {"ok": True}


@router.post("/push-token/remove")
def remove_push_token(body: PushTokenIn, me: Identity = Depends(require_identity)):
    """Signing out: this device stops notifying this account."""
    (supabase.table("push_tokens").delete()
     .eq("token", body.token).eq("salesperson_id", me.salesperson_id).execute())
    return {"ok": True}


# ─── Per design (the 2026-10-15 API, for an app not yet updated) ─────────────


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
    # A message about no design has no thread here: an app this old opens
    # threads by design, and would ask for one with no id.
    rows = [r for r in rows if r.get("session_id")]
    threads: Dict[str, Dict[str, Any]] = {}
    for m in sorted(rows, key=lambda r: r["created_at"]):
        t = threads.setdefault(m["session_id"], {"session_id": m["session_id"], "count": 0})
        t["count"] += 1
        t["last_body"] = m["body"][:140]
        t["last_at"] = m["created_at"]
        t["last_sender"] = m.get("sender_name") or ""
    if threads:
        try:
            names = (supabase.table("configurations")
                     .select("id, session_name, customer_name, salesperson_name")
                     .in_("id", list(threads)).execute().data or [])
        except Exception as e:
            logger.warning(f"unread thread names failed: {e}")
            names = []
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
def send(session_id: str, body: MessageIn,
         me: Identity = Depends(require_identity),
         tasks: BackgroundTasks = None):  # FastAPI injects it by type
    validate_uuid(session_id)
    row = load_owned_session(session_id, me, "id")
    owner = row.get("salesperson_id")
    text = body.body.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Empty message")
    return _insert(me, owner, session_id, text, tasks)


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
