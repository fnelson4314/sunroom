"""Who is asking, and are they allowed to have this row.

ONE code path, two identity sources. With AUTH_ENABLED=false the identity is a
fixed dev id; with it true the identity is the `sub` of a verified Supabase JWT.
Everything downstream — the ownership filter, the salesperson_id stamped onto new
rows, the 404-when-not-yours — is identical either way. Dev therefore exercises
the isolation logic every day, and turning auth on introduces exactly one new
behaviour: signature verification. See app/config.py for why it fails closed.

Tokens are verified against the project's PUBLISHED PUBLIC KEYS (JWKS), because
this project signs with an ECC P-256 key — ES256, asymmetric, no shared secret
anywhere in our config. The "Legacy HS256 (Shared Secret)" still listed in the
dashboard is the pre-rotation key and is not what new sign-ins are signed with.

`require_identity` SUBSUMES the old `require_api_key`, so routes take one
dependency rather than two and every route gets an identity for free. The static
X-API-Key is kept as a coarse gate in front of the endpoints that spend money —
it is shipped inside the web bundle, so it is not a secret and not security, just
a speed bump against a stray script.
"""

from __future__ import annotations

import json
import logging
import os
import urllib.request
from dataclasses import dataclass
from typing import Any, Dict, Optional

import jwt
from fastapi import Depends, HTTPException, Security, status
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer

from app.config import (
    API_KEYS,
    AUTH_ENABLED,
    DEV_SALESPERSON_ID,
    SUPABASE_JWKS_URL,
)

logger = logging.getLogger(__name__)

api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)
# auto_error=False so a missing header produces OUR 401 with a useful message
# rather than FastAPI's bare 403.
bearer_scheme = HTTPBearer(auto_error=False)

# Supabase puts the project ref in `aud` as "authenticated" for signed-in users.
_EXPECTED_AUDIENCE = "authenticated"

# The project signs with an ECC P-256 key → ES256. RS256 is accepted too so a
# future key rotation to RSA needs no code change. Listing algorithms EXPLICITLY
# is what refuses the alg=none and "HS256 using the public key as the secret"
# bypasses — never pass the header's own alg through.
_ALGORITHMS = ["ES256", "RS256"]

# Fetches the project's public keys once and caches them by `kid`, refetching
# only when a token arrives signed by a key it has not seen — which is exactly
# what makes a key rotation a non-event. Built lazily so nothing is set up (or
# can fail) while auth is off.
#
# BOTH PyJWT defaults are wrong here, and the pair of them took the whole app
# down on a flaky connection (2026-08-29):
#
#   timeout=30   ONE unreachable fetch stalls the request for half a minute, and
#                since this runs inside a threadpool dependency, every signed-in
#                request piles up behind its own 30s wait. The app looked hung,
#                not broken. Fail fast instead.
#   lifespan=300 A perfectly healthy server re-fetches every five minutes, which
#                is five minutes to the next chance to fail. Signing keys rotate
#                on the order of years; ask far less often.
_JWKS_TIMEOUT_S = 5
_JWKS_LIFESPAN_S = 3600

_jwk_client: Optional[jwt.PyJWKClient] = None

# Last known good public key per `kid`.
#
# These are PUBLIC keys and they rotate very rarely, so when the JWKS endpoint is
# briefly unreachable the right answer is to keep verifying with the key we
# already hold — not to 503 every signed-in rep out of the app because Supabase
# was slow for ten seconds. The blast radius is bounded by token expiry: a stale
# key can only verify a token that is itself still within its lifetime, and a
# token signed by a NEW key still misses the cache and fails closed.
_key_cache: Dict[str, Any] = {}


def _client() -> jwt.PyJWKClient:
    global _jwk_client
    if _jwk_client is None:
        _jwk_client = jwt.PyJWKClient(
            SUPABASE_JWKS_URL,
            cache_keys=True,
            lifespan=_JWKS_LIFESPAN_S,
            timeout=_JWKS_TIMEOUT_S,
        )
    return _jwk_client


def _kid(token: str) -> Optional[str]:
    """The `kid` this token claims, or None if it is unreadable.

    Header-only and UNVERIFIED, which is fine: it is used solely to pick which
    public key to check the signature against. A lie here selects the wrong key
    and the signature check then fails.
    """
    try:
        return jwt.get_unverified_header(token).get("kid")
    except jwt.PyJWTError:
        return None


def _signing_key(token: str):
    """The public key this token claims to be signed with."""
    kid = _kid(token)
    try:
        key = _client().get_signing_key_from_jwt(token).key
    except jwt.PyJWKClientError:
        cached = _key_cache.get(kid) if kid else None
        if cached is not None:
            logger.warning(
                "auth: JWKS endpoint unreachable — verifying with the cached "
                "key for kid=%s",
                kid,
            )
            return cached
        raise
    if kid:
        _key_cache[kid] = key
    return key


# The keys, on disk.
#
# Not an optimisation — the difference between the app working and not. On
# 2026-08-29 the endpoint served instantly to a browser while stalling EVERY
# non-browser client (urllib, curl, httpx, any HTTP version, any user agent):
# Cloudflare treats `.well-known/*` on this project differently by TLS
# fingerprint. `/rest/v1/` and `/auth/v1/health` on the same host answered in
# under 0.1s throughout, so nothing about the network or the host was wrong, and
# no amount of retrying was going to help.
#
# A signing key is PUBLIC and rotates on the order of years, so keeping the last
# fetched set on disk costs nothing and makes verification work with the JWKS
# endpoint unreachable, or with no network at all. To refresh by hand:
#
#   curl https://<project>.supabase.co/auth/v1/.well-known/jwks.json > .jwks-cache.json
#
# (or open that URL in a browser and save it, which is what worked here).
_JWKS_CACHE_FILE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".jwks-cache.json"
)


def _cache_keys_from(jwks: Dict[str, Any]) -> int:
    """Load a raw JWK set into `_key_cache`. Skips keys it cannot build."""
    loaded = 0
    for k in jwks.get("keys", []):
        try:
            kid = k.get("kid")
            if kid:
                _key_cache[kid] = jwt.PyJWK.from_dict(k).key
                loaded += 1
        except Exception:
            # One unusable key in the set must not discard the others.
            continue
    return loaded


def _fetch_jwks() -> Dict[str, Any]:
    """The raw JWK set from the project. Raises on any failure."""
    req = urllib.request.Request(
        SUPABASE_JWKS_URL, headers={"Accept": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=_JWKS_TIMEOUT_S) as r:
        return json.loads(r.read().decode("utf-8"))


def warm_jwks() -> None:
    """Load the signing keys up front, from the network or from disk.

    Never raises. Called at API startup so the first signed-in request does not
    pay for the fetch, and so the stale-key fallback has something to fall back
    TO the very first time the endpoint is unreachable.
    """
    if not AUTH_ENABLED:
        return

    try:
        jwks = _fetch_jwks()
        loaded = _cache_keys_from(jwks)
        if loaded:
            try:
                with open(_JWKS_CACHE_FILE, "w", encoding="utf-8") as f:
                    json.dump(jwks, f)
            except OSError as e:
                logger.warning(f"auth: could not write the JWKS cache file ({e})")
            logger.info("auth: cached %d signing key(s) from the network", loaded)
            return
        logger.warning("auth: the JWKS endpoint returned no usable keys")
    except Exception as e:
        logger.warning(f"auth: could not reach the JWKS endpoint ({e})")

    # Fall back to the last set that was fetched successfully. Verification then
    # keeps working exactly as before, because these keys do not change.
    try:
        with open(_JWKS_CACHE_FILE, encoding="utf-8") as f:
            loaded = _cache_keys_from(json.load(f))
        if loaded:
            logger.info("auth: loaded %d signing key(s) from %s",
                        loaded, os.path.basename(_JWKS_CACHE_FILE))
            return
    except FileNotFoundError:
        pass
    except Exception as e:
        logger.warning(f"auth: could not read the JWKS cache file ({e})")

    logger.error(
        "auth: NO signing keys available — signed-in requests will 503 until "
        "the JWKS endpoint is reachable or %s exists",
        os.path.basename(_JWKS_CACHE_FILE),
    )


@dataclass(frozen=True)
class Identity:
    """The caller. `salesperson_id` is what every row is filtered by."""

    salesperson_id: str
    email: Optional[str] = None
    is_admin: bool = False
    # The rep's own name, stamped onto a session at CREATE so the contract can
    # say who did the job. From `user_metadata`, which the signed-in user can
    # write -- fine for a name, where the worst case is a rep writing their own
    # name wrong on their own contract, and NOT fine for the role, which is why
    # `is_admin` above comes from `app_metadata` and must keep doing so.
    display_name: Optional[str] = None
    # True when this came from the dev fallback rather than a verified token.
    # Only used for logging/diagnostics — never for an access decision.
    is_dev: bool = False


def require_api_key(key: str = Security(api_key_header)) -> str:
    if not key or key not in API_KEYS:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing API key",
        )
    return key


def _claims(token: str) -> Dict[str, Any]:
    """Verify a Supabase access token and return its claims.

    Signature, expiry and audience are all checked. Every failure mode answers
    the same 401 with the same wording: which of them tripped is useful to us in
    the log and useful to an attacker in the response.
    """
    try:
        return jwt.decode(
            token,
            _signing_key(token),
            algorithms=_ALGORITHMS,
            audience=_EXPECTED_AUDIENCE,
            # A minute of slack for clock skew. Without it a laptop whose clock
            # runs slightly fast rejects tokens that are genuinely still valid,
            # and the rep sees "session expired" seconds after signing in.
            leeway=60,
        )
    except jwt.ExpiredSignatureError:
        logger.info("auth: rejected an expired token")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired — sign in again",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.InvalidTokenError as e:
        logger.warning(f"auth: rejected a token ({type(e).__name__})")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.PyJWKClientError as e:
        # No usable key: the endpoint is unreachable, or the token names a `kid`
        # the project does not publish. FAIL CLOSED — a verification step that
        # cannot run is a rejection, never a pass. 503 rather than 401 because
        # this is our outage, not the caller's bad credentials, and a 401 would
        # send a legitimately signed-in rep to the login screen to fail again.
        logger.error(f"auth: could not resolve a signing key ({e})")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Cannot verify sign-in right now — try again shortly",
        )


def _display_name(claims: Dict[str, Any]) -> Optional[str]:
    """The rep's own name out of `user_metadata`, or None.

    The same three keys, in the same order, as `nameFromSession` in the app's
    Auth context -- Supabase writes whichever one the dashboard or the client
    used, and a rep whose name is under `full_name` should not come out blank.

    It NEVER falls back to the email. A gmail address printed on a contract's
    Champion Rep line is worse than a blank the rep fills in by hand.
    """
    meta = claims.get("user_metadata") or {}
    for key in ("display_name", "full_name", "name"):
        value = meta.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


def identity_from_claims(claims: Dict[str, Any]) -> Identity:
    """Map verified claims onto an Identity.

    The role is read from `app_metadata` and NOWHERE else. `user_metadata` is
    writable by the signed-in user through the normal Supabase client, so a role
    stored there is a role anyone can grant themselves; `app_metadata` can only
    be set with the service key or from the dashboard.
    """
    sub = claims.get("sub")
    if not sub:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    app_meta = claims.get("app_metadata") or {}
    role = str(app_meta.get("role") or "").lower()
    return Identity(
        salesperson_id=str(sub),
        email=claims.get("email"),
        is_admin=role == "admin",
        is_dev=False,
        display_name=_display_name(claims),
    )


def require_identity(
    key: str = Depends(require_api_key),
    creds: Optional[HTTPAuthorizationCredentials] = Security(bearer_scheme),
) -> Identity:
    """The caller's identity. Use on every route; read `.salesperson_id`."""
    if not AUTH_ENABLED:
        # Dev mode. Deliberately NOT admin: an admin identity makes owns() short
        # -circuit to True on every call, so the ownership check would never
        # actually run until the day auth was switched on — the exact rot this
        # single-path design exists to prevent. As a plain identity it compares
        # ids on every request, matching because every dev row carries this id.
        # To exercise the admin path, mint a token (see test_auth.py) or turn
        # auth on and sign in; there is no third mode to keep working.
        return Identity(
            salesperson_id=DEV_SALESPERSON_ID, is_admin=False, is_dev=True
        )

    if creds is None or not creds.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign in to continue",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return identity_from_claims(_claims(creds.credentials))


def require_admin(me: Identity = Depends(require_identity)) -> Identity:
    """Routes only an admin may call (the cross-salesperson session list)."""
    if not me.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admins only",
        )
    return me


def load_owned_session(
    session_id: str, me: Identity, columns: str = "*"
) -> Dict[str, Any]:
    """Load a session the caller owns, or 404.

    404 and not 403 on purpose: a 403 confirms the row exists, which turns any
    of these endpoints into an oracle for enumerating other people's session
    ids. From outside, "not yours" and "not there" must look the same.

    THE one ownership implementation — sessions.py and generate.py both route
    through it, so a new endpoint cannot forget the check by copying a slightly
    wrong version. `salesperson_id` is appended to whatever columns the caller
    asks for, since the check needs it.
    """
    from app.database import supabase  # local: keeps auth importable without a DB

    select = columns if columns == "*" or "salesperson_id" in columns else (
        f"{columns}, salesperson_id"
    )
    result = (
        supabase.table("configurations").select(select).eq("id", session_id).execute()
    )
    if not result.data:
        raise HTTPException(status_code=404, detail="Session not found")
    row = result.data[0]
    if not owns(row, me):
        logger.warning(
            f"denied: {me.salesperson_id} tried to reach session {session_id}"
        )
        raise HTTPException(status_code=404, detail="Session not found")
    return row


def owns(row: Dict[str, Any], me: Identity) -> bool:
    """Does `me` own this row?

    Admin bypasses uniformly — read, write and delete — because per-verb admin
    rules are speculative complexity at this size. Rows carrying a NULL
    salesperson_id belong to nobody and are reachable only by an admin, which is
    what makes the pre-auth backfill visible enough to notice and fix.
    """
    if me.is_admin:
        return True
    owner = row.get("salesperson_id")
    return bool(owner) and str(owner) == me.salesperson_id
