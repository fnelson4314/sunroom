"""A retry re-runs the WHOLE pipeline, so it must not fire on a dead end.

Observed in production 2026-09-07: a revoked Replicate token returned 401, and
`generate_sunroom` (max_retries=2) retried the entire job three more times —
re-rendering the 3D composite on every attempt (composites 484521b, 485046b,
484714b) before failing identically. No AI credits were spent (Replicate never
ran the model), but four renderer runs were bought for nothing, and with several
reps generating at once that is real load.

The rule: fail once and loudly on anything a retry cannot fix (bad credentials,
no billing, a rejected request); keep retrying the things a retry exists for
(rate limits, 5xx, timeouts).

    python tests/test_retry_policy.py
"""

import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import httpx

from app.replicate_service import PermanentUpstreamError, _handle_http_error

SRC = Path(__file__).resolve().parents[1] / "app"


def _raise(status: int, body: str = "{}"):
    """Drive _handle_http_error the way the callers do."""
    request = httpx.Request("POST", "https://api.replicate.com/v1/predictions")
    response = httpx.Response(status_code=status, text=body, request=request)
    try:
        _handle_http_error(httpx.HTTPStatusError("x", request=request, response=response))
    except Exception as e:  # noqa: BLE001 — the type IS the assertion
        return e
    raise AssertionError(f"{status} raised nothing")


# ── permanent: retrying cannot fix these ─────────────────────────────────────
for status in (401, 402, 422):
    err = _raise(status)
    assert isinstance(err, PermanentUpstreamError), (
        f"{status} must be PermanentUpstreamError, got {type(err).__name__}"
    )

# 401 is the one that actually happened; keep its wording recognisable.
assert "invalid or missing" in str(_raise(401))

# ── retryable: a retry is exactly what these are for ─────────────────────────
for status in (429, 500, 502, 503):
    err = _raise(status)
    assert not isinstance(err, PermanentUpstreamError), (
        f"{status} must stay retryable, got PermanentUpstreamError"
    )
    assert isinstance(err, Exception)

# A missing OpenAI key is the same class of dead end as a bad Replicate token.
rs = (SRC / "replicate_service.py").read_text(encoding="utf-8")
assert re.search(
    r"raise PermanentUpstreamError\(\s*\n?\s*\"OPENAI_API_KEY missing", rs
), "a missing OPENAI_API_KEY must not be retried"

# ── the task honours it ──────────────────────────────────────────────────────
# Structural, because reaching the handler for real needs Celery, Redis, a
# session row and a live model call. What matters is that the permanence
# survives the collapse into "all variations failed" and is checked BEFORE
# self.retry — the ordering is the whole fix.
ts = (SRC / "tasks.py").read_text(encoding="utf-8")

assert "PermanentUpstreamError" in ts.split("\n\n")[0] or "PermanentUpstreamError," in ts, \
    "tasks.py must import PermanentUpstreamError"

assert re.search(
    r"if var_errors and all\(\s*\n?\s*isinstance\(err, PermanentUpstreamError\) for err in var_errors",
    ts,
), "a total failure of permanent errors must re-raise as permanent, not as a bare Exception"

guard = ts.find("if isinstance(e, PermanentUpstreamError):")
retry = ts.find("raise self.retry(exc=e, countdown=10)")
assert guard != -1, "the retry handler must special-case PermanentUpstreamError"
assert retry != -1, "the ordinary retry must still exist"
assert guard < retry, "the permanent-error guard must come BEFORE self.retry"

print(
    "retry policy: 401/402/422 and a missing OpenAI key fail once; "
    "429/5xx still retry; permanence survives 'all variations failed'"
)
sys.exit(0)
