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
        "label": f"V{len(existing) + 1}",
        "created_at": _now(),
        "draft_state": row.get("draft_state") or {},
        "render_urls": urls,
        "render_url": urls[0] if urls else None,
        "total_price": row.get("total_price"),
        "render_key": render_key,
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
    side = next((w for w in walls if w.get("id") in ("A", "C")), None)
    out = {
        "width_ft": _ceil_ft(front.get("widthIn")) if front else _ceil_ft(ds.get("roofOnlyWidthIn")),
        "depth_ft": _ceil_ft(side.get("widthIn")) if side else _ceil_ft(ds.get("roofOnlyDepthIn")),
        "height_ft": _ceil_ft(front.get("heightIn")) if front else _ceil_ft(ds.get("roofOnlyWallHeightIn")),
    }
    return {k: v for k, v in out.items() if v is not None}


def find(checkpoints: List[Dict[str, Any]], cid: str) -> Optional[Dict[str, Any]]:
    return next((c for c in checkpoints if c.get("id") == cid), None)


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
    return {
        "draft_state": state,
        "render_urls": urls,
        "render_url": urls[0] if urls else entry.get("render_url"),
        "total_price": entry.get("total_price"),
        "active_checkpoint": entry.get("id"),
        # The size columns are live columns too — see dimensions_of().
        **dimensions_of(state),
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
