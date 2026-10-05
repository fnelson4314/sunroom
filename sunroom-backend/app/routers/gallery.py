"""Example photos of past jobs ("houses like yours").

The photos are past customers' homes, so the bucket is PRIVATE and every
image is reached through a signed URL that expires. The app downloads the tag
INDEX once (small; filtering and ranking happen on the iPad, see
sunroom-app/utils/exampleMatch.ts) and asks for URLs only for the handful of
photos actually on screen.
"""
import logging
import re
from datetime import datetime, timezone
from typing import Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.auth import Identity, require_admin, require_identity
from app.database import supabase

router = APIRouter()
logger = logging.getLogger(__name__)

BUCKET = "gallery"
URL_TTL_S = 3600  # an appointment, not a permalink
MAX_URLS = 40     # two screens of results; the app never needs more at once
_ID = re.compile(r"^[0-9a-f]{16}$")


def _clean_tags(tags: Dict[str, str]) -> Dict[str, str]:
    # The agents' free-text notes are a labeling aid, not something to ship to
    # every iPad on every open.
    return {k: v for k, v in tags.items() if k != "note"}


@router.get("/index")
def gallery_index(_: Identity = Depends(require_identity)):
    """Every visible photo's id and tags."""
    try:
        rows, start = [], 0
        while True:
            page = (supabase.table("gallery_photos")
                    .select("id, tags, reviewed")
                    .eq("hidden", False)
                    .range(start, start + 999).execute().data)
            rows += page
            if len(page) < 1000:
                break
            start += 1000
        return [{"id": r["id"], "tags": _clean_tags(r["tags"]),
                 "reviewed": r["reviewed"]} for r in rows]
    except Exception as e:
        logger.error(f"gallery index failed: {e}")
        raise HTTPException(status_code=500, detail="Could not load example photos")


class UrlRequest(BaseModel):
    ids: List[str] = Field(..., max_length=MAX_URLS)
    size: Literal["thumb", "full"] = "thumb"


@router.post("/urls")
def gallery_urls(req: UrlRequest, _: Identity = Depends(require_identity)):
    """{id: signed url} for the photos on screen. Unknown ids are skipped."""
    ids = [i for i in dict.fromkeys(req.ids) if _ID.match(i)]
    if not ids:
        return {}
    try:
        signed = supabase.storage.from_(BUCKET).create_signed_urls(
            [f"{req.size}/{i}.webp" for i in ids], URL_TTL_S)
    except Exception as e:
        logger.error(f"gallery sign failed: {e}")
        raise HTTPException(status_code=502, detail="Could not load example photos")
    out = {}
    for s in signed:
        if s.get("error") or not s.get("signedURL"):
            continue
        pid = s["path"].split("/")[-1].removesuffix(".webp")
        out[pid] = s["signedURL"]
    return out


class Correction(BaseModel):
    tags: Optional[Dict[str, str]] = None
    hidden: Optional[bool] = None


@router.patch("/{photo_id}")
def correct_photo(photo_id: str, body: Correction, _: Identity = Depends(require_admin)):
    """An admin fixes a wrong tag or hides a photo. Marks it reviewed, which the
    labeling pipeline's upload step never overwrites."""
    if not _ID.match(photo_id):
        raise HTTPException(status_code=404, detail="Photo not found")
    found = (supabase.table("gallery_photos").select("tags")
             .eq("id", photo_id).limit(1).execute().data)
    if not found:
        raise HTTPException(status_code=404, detail="Photo not found")
    patch: Dict[str, object] = {"reviewed": True,
                                 "updated_at": datetime.now(timezone.utc).isoformat()}
    if body.tags is not None:
        patch["tags"] = {**found[0]["tags"], **body.tags}
    if body.hidden is not None:
        patch["hidden"] = body.hidden
    try:
        row = (supabase.table("gallery_photos").update(patch)
               .eq("id", photo_id).execute().data)
    except Exception as e:
        logger.error(f"gallery correction failed for {photo_id}: {e}")
        raise HTTPException(status_code=500, detail="Could not save the correction")
    return {"id": photo_id, "tags": _clean_tags(row[0]["tags"]) if row else None,
            "hidden": row[0]["hidden"] if row else None}
