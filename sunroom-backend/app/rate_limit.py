"""
Lightweight in-process rate limiter.

Redis-backed when Redis is reachable, in-process otherwise.

It began as in-memory only, which is a budget PER PROCESS: run two API instances
and each grants the full allowance, so the limit silently doubles at exactly the
moment scaling makes it matter. Redis is already running as the Celery broker,
so the shared counter costs one round trip and no new infrastructure.

The in-memory path is kept as the FALLBACK, not as dead code. A Redis blip must
not 500 the one endpoint that spends money, and it must not open the gate
either — degrading to a per-process budget is worse than shared but far better
than none, and it is what a single-process deployment has always had.

Applied ONLY to start_generation (the endpoint that spends money). Status polling
is intentionally NOT limited — the frontend polls /status every 4s by design.
"""
import logging
import time
from collections import defaultdict, deque

from fastapi import Depends, HTTPException, Request, status

from app.auth import Identity, require_identity
from app.config import REDIS_URL

logger = logging.getLogger(__name__)

# client key -> deque of request timestamps (monotonic seconds)
_hits: dict[str, deque] = defaultdict(deque)

# None = not tried yet, False = unavailable (do not keep retrying on every
# request), otherwise the client.
_redis = None


def _redis_client():
    global _redis
    if _redis is None:
        try:
            from redis import Redis

            # Short timeouts on purpose: this sits in front of a user action, so
            # a stalled Redis must fall back fast rather than hold the request.
            client = Redis.from_url(
                REDIS_URL, socket_timeout=0.5, socket_connect_timeout=0.5
            )
            client.ping()
            _redis = client
        except Exception as e:
            logger.warning("rate limit falling back to in-process (%s)", e)
            _redis = False
    return _redis or None


def _over_limit_redis(key: str, max_requests: int, window_seconds: int):
    """True/False if Redis answered, None if it could not.

    A sliding window as a sorted set of timestamps: drop what fell out of the
    window, record this hit, count what is left. All four commands go in ONE
    pipeline so concurrent requests cannot interleave between the count and the
    write — the failure that would let a burst through.

    The hit is recorded BEFORE the count, so a rejected request still occupies a
    slot. That is deliberate: a client hammering the endpoint stays blocked for
    the full window instead of being handed a free slot each time it is refused.
    """
    client = _redis_client()
    if client is None:
        return None
    now = time.time()
    try:
        pipe = client.pipeline()
        pipe.zremrangebyscore(f"rl:{key}", 0, now - window_seconds)
        pipe.zadd(f"rl:{key}", {f"{now}:{id(pipe)}": now})
        pipe.zcard(f"rl:{key}")
        pipe.expire(f"rl:{key}", window_seconds + 1)
        count = pipe.execute()[2]
        return count > max_requests
    except Exception as e:
        logger.warning("rate limit redis error, using in-process (%s)", e)
        return None


def _client_key(request: Request, me=None) -> str:
    """Who this budget belongs to.

    Prefer the authenticated identity over the IP: two salespeople working out of
    the same office share one NAT address, so an IP-keyed budget lets either of
    them exhaust the other's generations. Falls back to the IP when auth is off
    or the caller is anonymous.
    """
    if me is not None and getattr(me, "salesperson_id", None):
        return f"user:{me.salesperson_id}"
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return f"ip:{request.client.host}" if request.client else "unknown"


def rate_limit(max_requests: int, window_seconds: int):
    """FastAPI dependency factory: allow at most `max_requests` per rolling
    `window_seconds` per client. Raises 429 when exceeded."""

    def _dependency(request: Request, me: Identity = Depends(require_identity)):
        now = time.monotonic()
        key = _client_key(request, me)

        shared = _over_limit_redis(key, max_requests, window_seconds)
        if shared is not None:
            if shared:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many generation requests — slow down and retry shortly.",
                    headers={"Retry-After": str(window_seconds)},
                )
            return

        bucket = _hits[key]

        # Drop timestamps outside the window.
        cutoff = now - window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()

        if len(bucket) >= max_requests:
            retry_after = int(window_seconds - (now - bucket[0])) + 1
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many generation requests — slow down and retry shortly.",
                headers={"Retry-After": str(max(1, retry_after))},
            )

        bucket.append(now)

        # Opportunistic cleanup so idle clients don't accumulate empty deques.
        if len(_hits) > 1024:
            for k in [k for k, v in _hits.items() if not v]:
                _hits.pop(k, None)

    return _dependency
