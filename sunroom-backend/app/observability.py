"""Error reporting. ONE init, called from both entry points.

Every failure debugged on 2026-09-07 — a revoked Replicate token, a worker
running months-old code, a Supabase key the process never reloaded — was found
by tailing `railway logs` WHILE it happened. That does not work once a rep is
the one hitting it: what comes back is "it didn't work", from a driveway, hours
later. This turns that into a stack trace with the session id attached.

Off unless `SENTRY_DSN` is set, so dev and the test suite are untouched and
nothing here can break a local run. A DSN is public by design (it only permits
WRITING events), so unlike the other secrets it is safe in a dashboard or a
frontend bundle.
"""

import logging
import os

logger = logging.getLogger(__name__)


def _announce(msg: str) -> None:
    """Say it on stdout, not through logging.

    `init_sentry` runs at IMPORT time — before uvicorn installs its log config
    and before Celery installs its own — so `logger.info` here is swallowed and
    the one line telling you whether error reporting is on never appears. That
    was true of the first version of this file, in production, which is exactly
    the kind of silent gap it exists to prevent. print() goes to stdout, which
    every platform captures.
    """
    print(f"[observability] {msg}", flush=True)

SENTRY_DSN = os.getenv("SENTRY_DSN", "").strip()
# Distinguishes the API from the worker in the Sentry UI. They fail in very
# different ways and it is the first thing you want to filter on.
SENTRY_ENV = os.getenv("SENTRY_ENVIRONMENT", "production").strip()


def init_sentry(component: str) -> bool:
    """Wire up Sentry for `component` ("api" or "worker"). Returns whether it ran.

    Never raises. An error reporter that can take the service down with it is
    worse than no error reporter — the whole point is to be there when things
    are already going wrong.
    """
    if not SENTRY_DSN:
        _announce(
            f"SENTRY_DSN not set — error reporting is OFF for {component}. "
            "Failures will only appear in the platform logs."
        )
        return False
    try:
        import sentry_sdk
        from sentry_sdk.integrations.celery import CeleryIntegration
        from sentry_sdk.integrations.fastapi import FastApiIntegration

        integrations = (
            [CeleryIntegration()] if component == "worker" else [FastApiIntegration()]
        )
        sentry_sdk.init(
            dsn=SENTRY_DSN,
            environment=SENTRY_ENV,
            integrations=integrations,
            # NO request bodies, headers or user identifiers. Those carry the
            # Authorization header, the customer's name and the house photo url,
            # and none of that belongs in a third-party dashboard.
            send_default_pii=False,
            # Errors only. Tracing on a service whose slowest span is a
            # two-minute AI call tells you nothing you cannot read off the log,
            # and it is the part that costs money at volume.
            traces_sample_rate=0.0,
        )
        sentry_sdk.set_tag("component", component)
        _announce(f"Sentry initialised for {component} (env={SENTRY_ENV})")
        return True
    except Exception as e:  # noqa: BLE001 — see docstring
        _announce(f"Sentry init FAILED ({e}) — continuing without it")
        return False


def note_session(session_id: str) -> None:
    """Tag the current scope with the design being worked on.

    The single most useful field: "generation failed" is noise, "generation
    failed for 322b6521" can be opened, reproduced and re-rendered. A no-op
    when Sentry is off, so callers never need to check.
    """
    if not SENTRY_DSN:
        return
    try:
        import sentry_sdk

        sentry_sdk.set_tag("session_id", session_id)
    except Exception:  # noqa: BLE001
        pass
