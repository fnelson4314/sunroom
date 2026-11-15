"""The money ceiling (app/rate_limit.py). No network, no Redis.

Run: ./venv/Scripts/python.exe tests/test_daily_cap.py

What matters: a render past the per-account or company cap is refused and
NOT counted, the free previews have their own counter, and a per-minute limit
on one endpoint never spends another endpoint's allowance (audit 2026-11).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SUPABASE_URL", "https://ci.invalid")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "x")

from fastapi import HTTPException  # noqa: E402

from app import rate_limit as rl  # noqa: E402
from app.auth import Identity  # noqa: E402

rl._redis = False  # in-process path; the Redis path shares the same counting
rl.AI_DAILY_PER_USER, rl.AI_DAILY_GLOBAL = 3, 5

a, b = Identity(salesperson_id="rep-a"), Identity(salesperson_id="rep-b")


def refused(me, kind="ai"):
    try:
        rl.charge_daily(me, kind)
        return False
    except HTTPException as e:
        assert e.status_code == 429
        return True


assert not any(refused(a) for _ in range(3)), "three renders fit a cap of three"
assert refused(a), "the fourth is refused"
assert refused(a), "and keeps being refused"
day = [k for k in rl._day_counts if k.endswith(":rep-a") and ":ai:" in k][0]
assert rl._day_counts[day] == 3, "a refused render is not counted"

assert not refused(b) and not refused(b), "another rep has their own allowance"
assert refused(b), "...until the company cap (5) is reached"
assert not refused(a, "preview"), "previews count separately"

# Per-minute limits are keyed by endpoint: spending "preview" leaves "generate".
class Req:
    headers, client = {}, None

prev = rl.rate_limit(2, 60, "preview")
gen = rl.rate_limit(2, 60, "generate")
prev(Req(), a)
prev(Req(), a)
try:
    prev(Req(), a)
    raise AssertionError("third preview in a minute allowed")
except HTTPException:
    pass
gen(Req(), a)  # must not raise: a different endpoint's budget

print("daily cap: refused renders are not counted, previews and endpoints keep their own budgets")
