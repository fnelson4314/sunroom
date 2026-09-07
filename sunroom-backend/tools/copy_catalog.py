"""Copy the catalog from one Supabase project to another.

    python tools/copy_catalog.py                 # dry run against the target
    python tools/copy_catalog.py --apply

Sessions are NOT copied and never should be: the point of a separate production
project is that it starts with no test data. The CATALOG is different — it is
the real pricing and the prompt fragments, 3 product lines and 140 options, and
re-entering it by hand is both tedious and a pricing risk.

Source is the usual SUPABASE_URL / SUPABASE_SERVICE_KEY from .env. Target comes
from the environment, so the two never live in the same file:

    TARGET_SUPABASE_URL=https://<new>.supabase.co \
    TARGET_SUPABASE_SERVICE_KEY=<new secret> \
    python tools/copy_catalog.py --apply

IDs are preserved deliberately. `options.id` is what a saved design stores in
`selected_options` and `draft_state`, so a session created against one project
must still price correctly if it is ever read against the other. Fresh ids would
silently turn every stored option reference into a dangling one.

Idempotent: rows are upserted on id, so running it twice changes nothing and a
later price change can be re-copied by running it again.
"""

import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import SUPABASE_SERVICE_KEY, SUPABASE_URL  # noqa: E402

APPLY = "--apply" in sys.argv
TARGET_URL = (os.getenv("TARGET_SUPABASE_URL") or "").rstrip("/")
TARGET_KEY = os.getenv("TARGET_SUPABASE_SERVICE_KEY") or ""

# dimensions is empty in dev but copied anyway: if it ever gains rows, this
# script should not be the reason production silently lacks them.
TABLES = ["product_lines", "options", "dimensions"]

if not TARGET_URL or not TARGET_KEY:
    sys.exit(
        "Set TARGET_SUPABASE_URL and TARGET_SUPABASE_SERVICE_KEY.\n"
        "They are deliberately NOT read from .env — that file holds the source\n"
        "project, and copying a catalog onto itself is not a useful operation."
    )
if TARGET_URL.rstrip("/") == SUPABASE_URL.rstrip("/"):
    sys.exit("Target is the SAME project as the source. Refusing.")


def _req(base, key, path, method="GET", body=None, extra=None):
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
    }
    headers.update(extra or {})
    req = urllib.request.Request(
        base + path,
        method=method,
        headers=headers,
        data=json.dumps(body).encode() if body is not None else None,
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read().decode()
            return json.loads(raw) if raw.strip() else []
    except urllib.error.HTTPError as e:
        detail = e.read().decode()[:300]
        raise SystemExit(f"{method} {path} -> {e.code}: {detail}")


print(f"source: {SUPABASE_URL}")
print(f"target: {TARGET_URL}\n")

plan = {}
for table in TABLES:
    rows = _req(SUPABASE_URL, SUPABASE_SERVICE_KEY, f"/rest/v1/{table}?select=*")
    existing = _req(TARGET_URL, TARGET_KEY, f"/rest/v1/{table}?select=id")
    plan[table] = rows
    print(f"  {table:16s} source={len(rows):4d}  target={len(existing):4d} (before)")

total = sum(len(v) for v in plan.values())
if not APPLY:
    print(f"\nDRY RUN — {total} rows would be upserted. Re-run with --apply.")
    raise SystemExit(0)

print()
for table, rows in plan.items():
    if not rows:
        print(f"  {table:16s} nothing to copy")
        continue
    # merge-duplicates = upsert on the primary key, so re-running is a no-op
    # rather than a duplicate-key error.
    _req(
        TARGET_URL,
        TARGET_KEY,
        f"/rest/v1/{table}",
        method="POST",
        body=rows,
        extra={"Prefer": "resolution=merge-duplicates,return=minimal"},
    )
    after = _req(TARGET_URL, TARGET_KEY, f"/rest/v1/{table}?select=id")
    print(f"  {table:16s} copied {len(rows):4d} -> target now has {len(after)}")

print("\nCatalog copied. Sessions were NOT copied, by design.")
