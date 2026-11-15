"""Checkpoints: restore points inside one session.

A session used to hold exactly one live render set. `generate_sunroom` overwrote
`render_urls` and `autoSaveDraft` overwrote `draft_state`, so regenerating after
a tweak destroyed BOTH halves of the previous design — the picture the customer
liked and the configuration (and therefore the price) that produced it. The JPEGs
themselves were never deleted; only the row's pointer to them was. Checkpoints
are that bookkeeping, nothing more.

Shape — one entry per completed generation, newest last:

    {id, label, created_at, draft_state, render_urls, render_url,
     total_price, render_key}

The row's live columns ALWAYS mirror the active checkpoint. That is what keeps
this small: every screen that reads `render_url` / `draft_state` / `total_price`
(quote, session detail, the PDF, the configurator, refine) works unchanged, and
switching is a copy back onto those columns.

Everything here is pure — no supabase, no I/O — so `test_checkpoints.py` can
pin it without a database. The callers do the reads and writes.
"""

from __future__ import annotations

import math
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def normalize(checkpoints: Any) -> List[Dict[str, Any]]:
    """Whatever the column holds → a list. NULL (un-migrated) reads as empty."""
    return list(checkpoints) if isinstance(checkpoints, list) else []


def urls_of(row: Dict[str, Any]) -> List[str]:
    """The row's render list, tolerating the pre-`render_urls` single column."""
    urls = row.get("render_urls")
    if isinstance(urls, list) and urls:
        return [u for u in urls if u]
    single = row.get("render_url")
    return [single] if single else []


def _next_label_index(existing: List[Dict[str, Any]]) -> int:
    """The number for the next auto-label.

    Counting was enough until versions could be DELETED: with V2 gone, the count
    of [V1, V3] is 2 and the next generation would be a SECOND "V3". So take one
    past the highest V-number actually present, and one past the count, whichever
    is larger. With nothing deleted the two agree, so existing rows are unchanged.
    Renamed entries ("With gable") match no number and only feed the count.
    """
    highest = 0
    for entry in existing:
        label = str(entry.get("label") or "")
        if len(label) > 1 and label[0] in "Vv" and label[1:].isdigit():
            highest = max(highest, int(label[1:]))
    return max(len(existing), highest) + 1


def make_entry(
    row: Dict[str, Any],
    existing: List[Dict[str, Any]],
    render_urls: Optional[List[str]] = None,
    render_key: str = "",
) -> Dict[str, Any]:
    """Build a checkpoint from a session row.

    `render_urls` overrides the row's own list, for the generate path — the task
    has the URLs it just produced in hand before it writes them.

    The label is only "V<n>". Price and time are stored as their own fields and
    composed into the chip by the frontend, because a rename must not throw the
    price away and because a timestamp formatted HERE would carry the SERVER's
    timezone, not the rep's.
    """
    urls = [u for u in (render_urls if render_urls is not None else urls_of(row)) if u]
    return {
        "id": uuid.uuid4().hex,
        "label": f"V{_next_label_index(existing)}",
        "created_at": _now(),
        "draft_state": row.get("draft_state") or {},
        "render_urls": urls,
        "render_url": urls[0] if urls else None,
        "total_price": row.get("total_price"),
        "render_key": render_key,
        # The photo this version was drawn on. A retake changes the row's
        # photo, and switching back without it paired V1's points and render
        # with V2's photo (QA 2026-10-29, finding 13).
        "house_photo_url": row.get("house_photo_url"),
    }


def _ceil_ft(inches: Any) -> Optional[float]:
    """Inches -> CEILED feet, the same rule the configurator sends (inToCeilFt)."""
    try:
        n = float(str(inches))
    except (TypeError, ValueError):
        return None
    if n <= 0:
        return None
    return float(math.ceil(n / 12))


def dimensions_of(draft_state: Any) -> Dict[str, Any]:
    """The size columns for a config, in ceiled feet.

    These are live columns exactly like the price, so a switch has to move them
    too. Home, session detail, the quote's PROJECT SPECS and the CUSTOMER'S
    share page all read them, and restoring a version whose side wall is 120in
    while the row still said 11ft printed "Depth 11 ft" directly above a line
    item reading "120in -> 10 x 8 ft" on the customer's own quote.

    A patio cover has no walls, so its footprint is its own three fields.
    Anything that cannot be derived is OMITTED rather than written as null: a
    one-wall nook has no side wall, and blanking a dimension the row already
    holds would be worse than leaving it.
    """
    ds = draft_state if isinstance(draft_state, dict) else {}
    # A screen room keeps its OWN wall array, the same reason activeWalls()
    # exists in useConfigureState: reading the wrong one makes a screen room
    # silently price nothing. The configurator keeps the two in sync today, so
    # this changes no current row — it just stops the sync being load-bearing.
    line = ds.get("selectedProductLine")
    system = line.get("wall_system") if isinstance(line, dict) else None
    raw = ds.get("walls")
    if system == "2_inch":
        screen = ds.get("screenRoom")
        if isinstance(screen, dict) and isinstance(screen.get("walls"), list):
            raw = screen["walls"]
    walls = [w for w in raw if isinstance(w, dict)] if isinstance(raw, list) else []
    front = next((w for w in walls if w.get("id") == "B"), None)
    # A and C may be different lengths (user, 2026-09-15). The renderer draws
    # one rectangle at the DEEPER of them, so the depth column follows that
    # rather than whichever side wall comes first. sizeFields() in generate.tsx
    # is the other writer of these columns and carries the identical rule.
    sides = [w for w in walls if w.get("id") in ("A", "C")]
    side = max(sides, key=lambda w: _ceil_ft(w.get("widthIn")) or 0, default=None)
    out = {
        "width_ft": _ceil_ft(front.get("widthIn")) if front else _ceil_ft(ds.get("roofOnlyWidthIn")),
        "depth_ft": _ceil_ft(side.get("widthIn")) if side else _ceil_ft(ds.get("roofOnlyDepthIn")),
        "height_ft": _ceil_ft(front.get("heightIn")) if front else _ceil_ft(ds.get("roofOnlyWallHeightIn")),
    }
    return {k: v for k, v in out.items() if v is not None}


def find(checkpoints: List[Dict[str, Any]], cid: str) -> Optional[Dict[str, Any]]:
    return next((c for c in checkpoints if c.get("id") == cid), None)


def chosen_render(entry: Dict[str, Any]) -> Optional[str]:
    """Which of a version's renders is the current one.

    A version can hold several: the parallel variations of one generation, plus
    every touch-up made from it. `render_url` records the one that was PICKED,
    and only falls back to the first when it names nothing in the list — a
    legacy entry, or one whose renders have since changed.

    This used to be a bare `urls[0]`, which quietly threw the choice away. Row
    2e71aae7 is what that looks like: a touch-up at 03:43 became the row's live
    render, and the version it belonged to still pointed at the 00:31 original,
    so the moment anything re-activated that version the home screen, the PDF
    and the customer's share page all went back three hours.
    """
    urls = [u for u in (entry.get("render_urls") or []) if u]
    picked = entry.get("render_url")
    if picked and picked in urls:
        return picked
    return urls[0] if urls else picked


def activate_patch(entry: Dict[str, Any]) -> Dict[str, Any]:
    """The live-column patch that makes `entry` the active design.

    Full restore: the picture, the configuration, the price AND the size columns
    move together. A switch that brought back only the render would leave the
    quote pricing a configuration that is not the one on screen; one that left
    width_ft/depth_ft behind printed the previous version's dimensions in the
    customer's own PROJECT SPECS, above line items for the restored one.
    """
    urls = [u for u in (entry.get("render_urls") or []) if u]
    state = entry.get("draft_state") or {}
    patch = {
        "draft_state": state,
        "render_urls": urls,
        "render_url": chosen_render(entry),
        "total_price": entry.get("total_price"),
        "active_checkpoint": entry.get("id"),
        # The size columns are live columns too — see dimensions_of().
        **dimensions_of(state),
    }
    photo = photo_of(entry)
    if photo:
        patch["house_photo_url"] = photo
    return patch


def photo_of(entry: Dict[str, Any]) -> Optional[str]:
    """The house photo a version was drawn on: stored on newer entries, else
    the uploaded url its own config carries (`_meta.photoUri`). None when
    neither is a stored url, and then the row's photo is left alone."""
    url = entry.get("house_photo_url")
    if not url:
        meta = (entry.get("draft_state") or {}).get("_meta") or {}
        url = meta.get("photoUri") if isinstance(meta, dict) else None
    return url if isinstance(url, str) and url.startswith("http") else None


def delete_patch(
    entries: List[Dict[str, Any]], cid: str, active_id: Optional[str]
) -> Optional[Dict[str, Any]]:
    """The live-column patch for removing one saved version, or None to refuse.

    Refuses (None) when `cid` is not there, and when it is the LAST one. The last
    one cannot usefully go: the editor re-seeds a render-bearing row with no
    checkpoints on its next load, so the delete would silently undo itself and
    read as a broken button. Deleting the whole design is what the home screen's
    delete is for.

    Deleting the ACTIVE version has to move the live columns too. The row's
    render, config, price and size columns mirror the active checkpoint, so
    removing it without re-pointing them leaves the row describing a design that
    no longer has a checkpoint -- the unpaired state this whole module exists to
    prevent. The newest survivor takes over, through the SAME `activate_patch`
    a manual switch uses, so "what becomes live" has one implementation.

    Renders in storage are untouched, deliberately: a URL can be shared with
    another checkpoint (a refine appends to whichever is active) and the
    customer's share page serves whatever the row points at. This is bookkeeping,
    the same as the rest of the module.
    """
    entries = normalize(entries)
    if find(entries, cid) is None:
        return None
    remaining = [c for c in entries if c.get("id") != cid]
    if not remaining:
        return None
    patch: Dict[str, Any] = {"checkpoints": remaining}
    if active_id == cid:
        patch.update(activate_patch(remaining[-1]))
    return patch


def select_render_patch(row: Dict[str, Any], url: str) -> Optional[Dict[str, Any]]:
    """The patch for "this is the render I picked", or None if it is not ours.

    The editor's gallery says the render you are looking at is the one used for
    the quote and the share link. It was only ever a navigation parameter, so
    every surface that reads the ROW — the home card, session detail, the PDF
    and the customer's page — kept showing whichever render the pipeline had
    written last, and disagreed with the quote the rep had just built.

    The choice lands on the active checkpoint too, or switching away and back
    would discard it the same way a refine used to be discarded.

    A url that is not one of this session's own renders is refused rather than
    stored: the column feeds a public page, and a row pointing at another
    session's picture is worse than an unchanged one.
    """
    urls = [u for u in (row.get("render_urls") or [row.get("render_url")]) if u]
    # A session with no renders has nothing to pick (audit 2026-11, M-1).
    if url not in urls:
        return None
    patch: Dict[str, Any] = {"render_url": url}
    entries = normalize(row.get("checkpoints"))
    active = find(entries, row.get("active_checkpoint") or "")
    if active is not None and url in [u for u in (active.get("render_urls") or []) if u]:
        active["render_url"] = url
        patch["checkpoints"] = entries
    return patch


def reprice_patch(row: Dict[str, Any], total: float) -> Dict[str, Any]:
    """The patch for "this design's price was recomputed", row + active version.

    The quote screen RECOMPUTES the total from the row's own draft_state rather
    than trusting the stored one, because a stored total can predate a pricing
    fix — the gable undercharge auto-corrects on load, and so does the entry
    door's Cambridge line added on 2026-09-13. It showed the corrected number and
    never wrote it back, so the home card, the session list and the PDF all kept
    printing the old one: "I see the new price ... but when I go back to the home
    screen the new price and quote did not save" (user, 2026-09-13).

    Lands on the ACTIVE CHECKPOINT as well as the row, for the same reason
    select_render_patch does: the row's live columns mirror the active version,
    and switching away and back is a copy BACK onto them. Without that, the
    corrected price would survive until the rep touched the version strip and
    then silently revert.

    Only the ACTIVE entry moves. The other checkpoints keep the price their own
    design was quoted at, which is what makes a version worth restoring.
    """
    patch: Dict[str, Any] = {"total_price": total}
    entries = normalize(row.get("checkpoints"))
    active = find(entries, row.get("active_checkpoint") or "")
    if active is not None:
        active["total_price"] = total
        patch["checkpoints"] = entries
    return patch


def rollback_live_price(row: Dict[str, Any]) -> Dict[str, Any]:
    """Price and size columns back to the design that actually EXISTS.

    generate.tsx writes `total_price` and width/depth/height_ft onto the row
    BEFORE the pipeline runs -- it has to, because `_append_checkpoint` reads the
    price off the row to build the entry. When the generation then fails or is
    cancelled, no checkpoint is written and those columns are left describing a
    design that was never drawn. Row 6641ee9a is what that looks like: the home
    card, session detail and the CUSTOMER'S share page all read $81,169 and 23ft
    over a render that is the $64,865, 21ft design.

    Only the money and the measurements roll back. `draft_state` deliberately
    does NOT: the rep's edited configuration is the work they are about to retry,
    and throwing it away is the failure that destroyed two sessions before.

    Empty when there is no active checkpoint -- a first generation that fails has
    no earlier design to describe, so its columns are the intent and can stay.
    """
    active = find(normalize(row.get("checkpoints")), row.get("active_checkpoint") or "")
    if active is None:
        return {}
    return {
        "total_price": active.get("total_price"),
        **dimensions_of(active.get("draft_state")),
    }


def with_appended_render(
    checkpoints: List[Dict[str, Any]], active_id: Optional[str], url: str
) -> List[Dict[str, Any]]:
    """Record a refine's output on the active checkpoint.

    A follow-up text edit belongs to the design it was made from — V2's three
    wording edits must not follow you back to V1. Falls back to the last
    checkpoint when nothing is marked active (rows that predate the column).
    """
    out = normalize(checkpoints)
    if not out or not url:
        return out
    target = find(out, active_id) if active_id else None
    if target is None:
        target = out[-1]
    urls = [u for u in (target.get("render_urls") or []) if u]
    if url in urls:
        return out
    target["render_urls"] = [*urls, url]
    # ...and it becomes that version's CURRENT render, exactly as the refine
    # already does for the row's own column. Appending to the list alone left
    # the entry pointing at the render the edit replaced.
    target["render_url"] = url
    return out


def sync_after_rename(
    checkpoints: List[Dict[str, Any]], cid: str, label: str
) -> List[Dict[str, Any]]:
    out = normalize(checkpoints)
    entry = find(out, cid)
    if entry is None:
        return out
    entry["label"] = label
    return out
