"""One prediction gets a five-minute budget, then it is CANCELLED and retried.

2026-09-13: a gpt-image-2 prediction ran 363s and came back `failed: ReadTimeout`
from Replicate's own call into OpenAI. The Celery retry after it took 99s and
succeeded. MAX_WAIT was 600, so nothing here capped anything -- the provider gave
up before we would have. But the ceiling was the real exposure: a prediction that
simply hangs held the worker for ten minutes, and generate_sunroom's
max_retries=2 made the worst case near thirty.

Run: ./venv/Scripts/python.exe tests/test_poll_timeout.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import replicate_service as rs  # noqa: E402

# ── The budget ──────────────────────────────────────────────────────────────
# A healthy edit lands in ~99s. The cap has to clear that with real room (a slow
# but SUCCEEDING render must never be killed -- that turns one slow render into
# three) while staying far enough under the old 600 to be worth having.
assert 180 <= rs.MAX_WAIT <= 360, f"MAX_WAIT={rs.MAX_WAIT} is outside the useful band"
assert rs.MAX_WAIT == 300, "the user set this to five minutes"
assert rs.MAX_WAIT % rs.POLL_INTERVAL == 0, (
    "the budget must be a whole number of polls or the loop stops short of it"
)


class FakeResponse:
    def __init__(self, payload):
        self._payload = payload

    def raise_for_status(self):
        pass

    def json(self):
        return self._payload


class FakeClient:
    """Replicate, as far as _poll_prediction can tell."""

    def __init__(self, status="processing"):
        self.status = status
        self.polls = 0
        self.cancels = []

    def get(self, url, headers=None, **kw):
        self.polls += 1
        return FakeResponse({"status": self.status, "output": "https://x/y.png"})

    def post(self, url, headers=None, **kw):
        self.cancels.append(url)
        return FakeResponse({})


# Don't actually wait five minutes for the test.
rs.time.sleep = lambda _s: None

# ── A prediction that never settles is capped, then cancelled ───────────────
c = FakeClient("processing")
try:
    rs._poll_prediction(c, "stuck123")
    raise AssertionError("a stalled prediction must not return normally")
except Exception as e:
    assert "timed out" in str(e), f"unexpected error: {e}"
    # Retryable, NOT permanent: a stall is exactly what the retry exists for.
    # A PermanentUpstreamError here would turn a transient provider wobble into
    # a dead end the rep cannot get past. See tests/test_retry_policy.py.
    assert not isinstance(e, rs.PermanentUpstreamError), (
        "a timeout must stay retryable"
    )

assert c.polls == rs.MAX_WAIT // rs.POLL_INTERVAL, (
    f"polled {c.polls} times, expected {rs.MAX_WAIT // rs.POLL_INTERVAL}"
)
# THE CANCEL IS THE POINT. Without it the abandoned prediction keeps running on
# Replicate while the retry starts a second one beside it: two charges and two
# GPUs for one render the rep sees once.
assert len(c.cancels) == 1, f"expected exactly one cancel, got {c.cancels}"
assert c.cancels[0].endswith("/predictions/stuck123/cancel"), c.cancels[0]

# ── A cancelled prediction stops the loop immediately ───────────────────────
# Without its own branch "canceled" matches no arm, falls through, and gets
# re-polled until MAX_WAIT -- burning the whole budget on a settled answer.
c = FakeClient("canceled")
try:
    rs._poll_prediction(c, "gone456")
    raise AssertionError("a cancelled prediction must not return normally")
except Exception as e:
    assert "cancel" in str(e).lower(), f"unexpected error: {e}"
assert c.polls == 1, f"a cancelled prediction was polled {c.polls} times, want 1"
assert c.cancels == [], "no need to cancel something already cancelled"

# ── The happy path is untouched ─────────────────────────────────────────────
c = FakeClient("succeeded")
assert rs._poll_prediction(c, "ok789") == "https://x/y.png"
assert c.polls == 1 and c.cancels == []

# ── A cancel that fails must not mask the timeout ───────────────────────────
class ExplodingClient(FakeClient):
    def post(self, url, headers=None, **kw):
        raise RuntimeError("replicate unreachable")


c = ExplodingClient("processing")
try:
    rs._poll_prediction(c, "stuck999")
    raise AssertionError("expected a timeout")
except Exception as e:
    assert "timed out" in str(e), (
        f"a failing cancel replaced the timeout with a worse error: {e}"
    )

print("poll timeout: 5-minute budget, cancelled on give-up, still retryable")
