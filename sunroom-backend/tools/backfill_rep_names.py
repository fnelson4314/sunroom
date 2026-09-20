"""Name the rep on sessions created before the row started recording one.

    python tools/backfill_rep_names.py           # dry run, changes nothing
    python tools/backfill_rep_names.py --apply

RUN THE MIGRATION FIRST:

    ALTER TABLE configurations ADD COLUMN salesperson_name text;

The contract's "Champion Rep" line names WHO DID THE SESSION (user,
2026-09-19). Sessions created from now on carry `salesperson_name`, stamped at
insert from the verified token. Everything older has only a `salesperson_id`,
so the app falls back to the signed-in rep's own name — right when they open
their own work, and BLANK when anyone else does. This fills those in, once,
from the accounts themselves.

Three rules, all deliberate:

  - Only ever FILLS A NULL. A stored name is the record of who did the job and
    may have been corrected by hand; this has no business overruling it.
  - NEVER the email. A gmail address on a contract's Champion Rep line is
    worse than a blank the rep fills in, so an account with no display name
    leaves its rows alone. Same rule as `_display_name` in app/auth.py, and
    the reason this reads the metadata rather than the address beside it.
  - A name here is TODAY'S name, not the one in force when the job was sold.
    That is the one thing a backfill cannot recover, and it is why this is a
    one-off rather than something the app does at read time.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import supabase  # noqa: E402

APPLY = "--apply" in sys.argv

# The same three keys, in the same order, as app/auth.py's _display_name and
# the app's own nameFromSession. Supabase writes whichever the dashboard or
# the client used.
NAME_KEYS = ("display_name", "full_name", "name")


def name_of(user) -> str | None:
    meta = getattr(user, "user_metadata", None) or {}
    for key in NAME_KEYS:
        value = meta.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


names: dict[str, str] = {}
for u in supabase.auth.admin.list_users() or []:
    uid = getattr(u, "id", None)
    got = name_of(u)
    if uid and got:
        names[str(uid)] = got

print(f"{len(names)} account(s) with a display name:")
for uid, got in sorted(names.items(), key=lambda kv: kv[1]):
    print(f"  {uid[:8]}  {got}")
if not names:
    print("  none — set one in Supabase before backfilling, or this does nothing.")
    raise SystemExit(0)

try:
    rows = (
        supabase.table("configurations")
        .select("id, session_name, salesperson_id, salesperson_name")
        .is_("salesperson_name", "null")
        .execute()
    ).data or []
except Exception as e:
    raise SystemExit(
        f"could not read the column ({e}).\n"
        "Run the migration first:\n"
        "  ALTER TABLE configurations ADD COLUMN salesperson_name text;"
    )

planned = []
skipped = 0
for row in rows:
    who = names.get(str(row.get("salesperson_id") or ""))
    if not who:
        skipped += 1
        continue
    planned.append((row, who))

print(f"\n{len(rows)} row(s) with no name; {len(planned)} can be filled, {skipped} cannot.")
for row, who in planned:
    label = (row.get("session_name") or "(unnamed)")[:34]
    print(f"  {row['id'][:8]}  {label:34s} -> {who}")

if not APPLY:
    print("\nDRY RUN — nothing written. Re-run with --apply.")
    raise SystemExit(0)

written = 0
for row, who in planned:
    try:
        supabase.table("configurations").update(
            {"salesperson_name": who}
        ).eq("id", row["id"]).execute()
        written += 1
    except Exception as e:  # one bad row must not abandon the rest
        print(f"  FAILED {row['id'][:8]}: {e}")
print(f"\nwrote {written} of {len(planned)} rows")
