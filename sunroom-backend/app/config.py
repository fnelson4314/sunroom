from dotenv import load_dotenv
import os
import uuid
from fastapi import HTTPException

def validate_uuid(value: str) -> str:
    try:
        uuid.UUID(value)
        return value
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid ID format")

load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_SERVICE_KEY = os.getenv("SUPABASE_SERVICE_KEY")
REPLICATE_API_TOKEN = os.getenv("REPLICATE_API_TOKEN")
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379")
API_KEY = os.getenv("API_KEY", "dev-key-123")
# Comma-separated: every value is accepted. Rotation is "new,old" for one web
# release (iPads keep a cached bundle), then "new". Not a secret either way --
# it ships in the bundle -- just a speed bump (security audit 2026-11, L-1).
API_KEYS = {k.strip() for k in API_KEY.split(",") if k.strip()}

# ─── Auth ─────────────────────────────────────────────────────────────────────
# Real per-salesperson identity, behind a switch so dev stays frictionless.
#
# The design that matters is NOT the switch, it is that there is ONE code path.
# Ownership filtering, the salesperson_id written onto new rows, and the
# 404-when-not-yours all run IDENTICALLY in both modes; only where the id comes
# from changes. That way dev exercises the isolation logic every day and flipping
# the flag introduces exactly one new thing — signature verification. A switch
# that swapped in a whole second path would leave that path untested until the
# day it had to work.
#
# Defaults to OFF, and opt-in only: a missing or misspelled var must never be
# what turns auth off.
AUTH_ENABLED = os.getenv("AUTH_ENABLED", "false").strip().lower() in (
    "1", "true", "yes", "on",
)

# Where the project publishes the PUBLIC keys its access tokens are signed with.
#
# This project signs with an ECC P-256 key (Dashboard → Settings → JWT Keys →
# "CURRENT KEY / ECC (P-256)"), i.e. ES256, which is asymmetric — there is no
# secret to configure and nothing sensitive here. The "Legacy HS256 (Shared
# Secret)" listed under "Previously used keys" is the OLD key, kept only so
# tokens minted before the rotation stay verifiable until they expire; it is not
# what new sign-ins are signed with, and configuring it would verify nothing the
# project issues today.
#
# Derived rather than configured: it is always this path under SUPABASE_URL, so
# a separate env var would only ever be a way to get it wrong.
SUPABASE_JWKS_URL = (
    f"{SUPABASE_URL.rstrip('/')}/auth/v1/.well-known/jwks.json"
    if SUPABASE_URL
    else ""
)

# Who everything belongs to while auth is off. Deliberately NOT uuid-shaped so a
# dev row can never be mistaken for a real account's, and so a stray dev row
# shows up as obviously wrong rather than as somebody's data.
DEV_SALESPERSON_ID = os.getenv("DEV_SALESPERSON_ID", "dev-salesperson-1")

# FAIL CLOSED. Without somewhere to fetch the signing keys from, every token is
# unverifiable; the tempting behaviours (fall back to the dev identity, or accept
# unverified claims) are both "auth is quietly off on a deployed instance". Refuse
# to start instead — at import, so it is impossible to serve one request first.
# The same principle applies at request time in app/auth.py: an unreachable JWKS
# endpoint answers 401, never "let them through".
if AUTH_ENABLED and not SUPABASE_URL:
    raise RuntimeError(
        "AUTH_ENABLED=true but SUPABASE_URL is not set, so there is no JWKS "
        "endpoint to verify access tokens against. Set it in "
        "sunroom-backend/.env, or set AUTH_ENABLED=false to run without auth."
    )

# Browser origins allowed to call this API, comma-separated:
#
#   CORS_ORIGINS=https://sunroom.example.com,https://staging.example.com
#
# Unset means "*", which is what the four-terminal dev setup needs — the Expo
# web bundle is served from whichever port Expo picked, and pinning a list here
# would break local work every time that port moved.
#
# "*" is not as bad as it looks: this API authenticates with an Authorization
# HEADER, not cookies, so a browser will not attach a victim's credentials to a
# cross-site request the way it would with cookie auth. It is still wider than
# it needs to be in production, which is why AUTH_ENABLED=true without it warns
# loudly in app/main.py. Not fatal, deliberately: refusing to boot would take a
# live sales team down over a header, and a rep in a driveway cannot fix env
# vars. Fail closed on things that make auth a lie; warn on things that make it
# wider than ideal.
# Trailing slashes are stripped: a browser sends `Origin: https://host` with no
# path and no trailing slash, so "https://host/" in this list matches NOTHING
# and fails as a silent CORS rejection in the browser console, far from here.
CORS_ORIGINS = [
    o.strip().rstrip("/")
    for o in os.getenv("CORS_ORIGINS", "").split(",")
    if o.strip().rstrip("/")
] or ["*"]