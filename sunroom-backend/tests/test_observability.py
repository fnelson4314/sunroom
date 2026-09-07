"""Error reporting must be invisible when off and harmless when broken.

It exists because every failure on 2026-09-07 was caught by tailing logs while
it happened, which does not work once a rep in a driveway is the one hitting it.
But a reporter that can take the API or the worker down with it is worse than
none — it would fail at exactly the moment things are already going wrong.

    python tests/test_observability.py
"""

import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import app.observability as obs

SRC = Path(__file__).resolve().parents[1] / "app" / "observability.py"
TEXT = SRC.read_text(encoding="utf-8")

# ── off by default ───────────────────────────────────────────────────────────
# The suite and every dev machine run without a DSN, so this is the normal path.
obs.SENTRY_DSN = ""
assert obs.init_sentry("worker") is False, "no DSN must mean no reporting"
assert obs.init_sentry("api") is False
# Callers never guard these, so they must be safe to call unconditionally.
assert obs.note_session("322b6521") is None

# ── never fatal ──────────────────────────────────────────────────────────────
# A DSN that cannot possibly work must still not raise: an unparseable string,
# and one pointing nowhere.
for bad in ("not-a-dsn", "http://@/", "https://key@127.0.0.1:1/99"):
    obs.SENTRY_DSN = bad
    try:
        obs.init_sentry("worker")  # True or False, but never an exception
        obs.note_session("s")
    except Exception as e:  # noqa: BLE001
        raise AssertionError(f"init/note raised on DSN {bad!r}: {e}")
obs.SENTRY_DSN = ""

# ── privacy guarantees are structural ────────────────────────────────────────
# These cannot be asserted at runtime without a live DSN, and they are the
# reason this is safe to point at a third party at all.
assert re.search(r"send_default_pii\s*=\s*False", TEXT), (
    "send_default_pii must be False — request bodies and headers carry the "
    "Authorization header, the customer name and the house photo url"
)
assert re.search(r"traces_sample_rate\s*=\s*0\.0", TEXT), (
    "tracing stays off: the slowest span is a two-minute AI call and it is the "
    "part that costs money at volume"
)
assert "sentry_sdk.set_tag(\"session_id\"" in TEXT, (
    "the session id is the whole point — 'generation failed' is noise, "
    "'generation failed for 322b6521' is reproducible"
)

# ── both entry points wire it up, and the task tags the session ──────────────
app_dir = Path(__file__).resolve().parents[1] / "app"
worker = (app_dir / "worker.py").read_text(encoding="utf-8")
main = (app_dir / "main.py").read_text(encoding="utf-8")
tasks = (app_dir / "tasks.py").read_text(encoding="utf-8")

assert 'init_sentry("worker")' in worker, "the worker must initialise reporting"
assert 'init_sentry("api")' in main, "the api must initialise reporting"
assert "note_session(session_id)" in tasks, "generate_sunroom must tag its session"

# The worker init has to precede the Celery app, or an exception thrown while
# Celery wires itself up is reported by nobody.
assert worker.index('init_sentry("worker")') < worker.index("celery_app = Celery"), (
    "init_sentry must run BEFORE the Celery app is constructed"
)

# init_sentry runs at IMPORT time, before uvicorn or Celery install their log
# config, so logger.* is swallowed and the startup line never appears. It did
# not appear in production. The announcement must go to stdout.
assert "_announce" in TEXT and "print(" in TEXT, (
    "init messages must go to stdout — logging is not configured yet at import"
)
# The OFF message must be announced, not logged.
off_line = [l for l in TEXT.splitlines() if "reporting is OFF" in l]
assert off_line, "the OFF message vanished"
assert not any("logger." in l for l in off_line), (
    "the reporting-is-OFF line must not go through logging"
)

print(
    "observability: off without a DSN, never fatal with a bad one, no PII, "
    "no tracing, session tagged, both entry points wired"
)
sys.exit(0)
