"""Fill the size columns on rows that never got them.

    python tools/backfill_dimensions.py           # dry run, changes nothing
    python tools/backfill_dimensions.py --apply

`width_ft` / `depth_ft` / `height_ft` are read by Home, session detail, the
quote's PROJECT SPECS and the CUSTOMER'S share page. Every patio cover wrote
them as NULL, because both generate.tsx write sites derived them from
wallB/sideWall and a cover has no walls — its footprint is roofOnlyWidthIn /
DepthIn / WallHeightIn, which were sitting on the row unused. Fixed at
write-time on 2026-09-07; this is the one-off for rows created before that.

It reuses `checkpoints.dimensions_of()`, the SAME helper the generate path and
the checkpoint copy-back use, so a backfilled row cannot disagree with one
written today.

Two rules, both deliberate:
  - Only ever FILLS a null. An existing value is left alone, whatever it says —
    a stored dimension may have been corrected by hand and this script has no
    business overruling it.
  - A row whose draft_state cannot answer is skipped, not zeroed. "No size" is
    an honest blank; "0 ft" under a real price reads as a broken session.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.checkpoints import dimensions_of  # noqa: E402
from app.database import supabase  # noqa: E402

APPLY = "--apply" in sys.argv
FIELDS = ("width_ft", "depth_ft", "height_ft")

rows = (
    supabase.table("configurations")
    .select("id, session_name, customer_name, draft_state, width_ft, depth_ft, height_ft")
    .execute()
    .data
    or []
)

planned, skipped, complete = [], [], 0
for row in rows:
    missing = [f for f in FIELDS if row.get(f) is None]
    if not missing:
        complete += 1
        continue
    derived = dimensions_of(row.get("draft_state"))
    patch = {f: derived[f] for f in missing if f in derived}
    if not patch:
        skipped.append(row)
        continue
    planned.append((row, patch))

print(f"{len(rows)} rows | {complete} already complete | "
      f"{len(planned)} fillable | {len(skipped)} cannot be derived")
print()
for row, patch in planned:
    name = row.get("customer_name") or row.get("session_name") or "(unnamed)"
    have = {f: row.get(f) for f in FIELDS}
    print(f"  {row['id'][:8]}  {name[:34]:34s}  {have} -> {patch}")

if not APPLY:
    print("\nDRY RUN — nothing written. Re-run with --apply.")
    raise SystemExit(0)

written = 0
for row, patch in planned:
    try:
        supabase.table("configurations").update(patch).eq("id", row["id"]).execute()
        written += 1
    except Exception as e:  # one bad row must not abandon the rest
        print(f"  FAILED {row['id'][:8]}: {e}")
print(f"\nwrote {written} of {len(planned)} rows")
