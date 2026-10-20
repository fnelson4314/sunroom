import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.auth import warm_jwks
from app.observability import init_sentry
import os

from app.config import AUTH_ENABLED, CORS_ORIGINS, DEV_SALESPERSON_ID
from app.routers import catalog, sessions, generate, share, gallery, feedback, messages

logger = logging.getLogger(__name__)

init_sentry("api")

# Railway sets these on every deployed service and they never exist on the
# workstation, so this is "are we serving real customers" without a new env var
# to forget.
DEPLOYED = bool(os.getenv("RAILWAY_ENVIRONMENT_ID") or os.getenv("RAILWAY_ENVIRONMENT"))

# FAIL CLOSED in production. AUTH_ENABLED defaults to off so local dev needs no
# setup, which means a deployed API whose variable was lost or renamed would
# come up with every request treated as one fake user and nothing looking
# broken. Refuse to start instead. API only, on purpose: the worker never
# authenticates anyone and must not be taken down by this.
if DEPLOYED and not AUTH_ENABLED:
    raise RuntimeError(
        "Refusing to start: this is a deployed instance and AUTH_ENABLED is not "
        "true. Set AUTH_ENABLED=true on the Railway service."
    )

# The interactive docs and the OpenAPI schema list every route and field. Handy
# locally; in production they are a map for anyone probing the API, and nothing
# in the app reads them.
app = FastAPI(
    title="Sunroom API",
    docs_url=None if DEPLOYED else "/docs",
    redoc_url=None if DEPLOYED else "/redoc",
    openapi_url=None if DEPLOYED else "/openapi.json",
)

if not AUTH_ENABLED:
    # Loud, every boot. The whole risk of a convenience switch is that a
    # deployed instance quietly keeps running with it on, and nobody notices
    # because nothing looks broken — everything just belongs to one fake user.
    logger.warning(
        "AUTH IS OFF — every request is treated as %r and sessions are NOT "
        "separated. Set AUTH_ENABLED=true before "
        "anyone but you can reach this host.",
        DEV_SALESPERSON_ID,
    )

if AUTH_ENABLED and CORS_ORIGINS == ["*"]:
    # Real accounts behind a wide-open origin list. Same reasoning as the AUTH
    # warning above: the danger of a permissive default is that a deployed
    # instance keeps it forever because nothing looks broken.
    logger.warning(
        "CORS is open to every origin while AUTH_ENABLED=true. Set "
        "CORS_ORIGINS to the real web origin(s) before this host is public."
    )

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("startup")
def _warm_signing_keys() -> None:
    """Pull the JWKS before the first request needs it.

    Never fatal: it logs and moves on if the network is not there yet. The point
    is that a rep's first request of the day does not pay for the fetch, and
    that auth.py's stale-key fallback has something cached the first time the
    connection wobbles mid-appointment.
    """
    warm_jwks()


app.include_router(catalog.router,  prefix="/catalog",  tags=["Catalog"])
app.include_router(sessions.router, prefix="/sessions", tags=["Sessions"])
app.include_router(generate.router, prefix="/generate", tags=["Generate"])
# PUBLIC — the customer's read-only copy of one design, reached by an
# unguessable token and nothing else. The only unauthenticated router; see
# app/routers/share.py for the rules it keeps.
app.include_router(share.router, prefix="/share", tags=["Share"])
app.include_router(gallery.router, prefix="/gallery", tags=["Gallery"])
app.include_router(feedback.router, prefix="/feedback", tags=["Feedback"])
app.include_router(messages.router, prefix="/messages", tags=["Messages"])

@app.get("/")
def health_check():
    """Health, and whether this server expects a login.

    `auth_required` is the frontend's SINGLE source of truth for the toggle — it
    asks here at startup rather than carrying its own copy of the flag. A client
    configured out of sync with its server is either a login screen you cannot
    get past or, worse, no login screen in front of a server that wants one.
    Flipping the .env now flips both halves.
    """
    return {"status": "ok", "auth_required": AUTH_ENABLED}