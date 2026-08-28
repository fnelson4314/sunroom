"""Send one Expo push notification. Nothing more.

A generation takes two to three minutes — long enough that the rep locks the
phone and keeps talking to the customer. A locked phone suspends the app's JS,
so its own poller stops and only a message from the server arrives.

**No device registry.** The token rides along with the generate request and is
carried to the task that finishes that render. The only thing anyone wants
notifying about is the render they just asked for, so a token that expires with
the job is the whole lifecycle — no table, no re-registration, nothing to
garbage-collect.

Fire-and-forget by design: a finished render must never fail because a
notification did not go out.
"""
import logging

import httpx

logger = logging.getLogger(__name__)

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"


def send_push(token: str, title: str, body: str, data: dict | None = None) -> bool:
    """Best-effort push. Returns whether Expo accepted it; never raises."""
    if not token or not str(token).startswith("ExponentPushToken"):
        # No token is the normal case until this app has an EAS project id
        # (see sunroom-app/services/notify.ts) — not an error, and not worth a
        # log line on every single generation.
        return False
    try:
        resp = httpx.post(
            EXPO_PUSH_URL,
            json={"to": token, "title": title, "body": body, "data": data or {}},
            timeout=10,
        )
        ok = resp.status_code == 200
        if not ok:
            logger.warning(f"Expo push rejected ({resp.status_code}): {resp.text[:200]}")
        return ok
    except Exception as e:
        logger.warning(f"Could not send push: {e}")
        return False
