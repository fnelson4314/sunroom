import ssl

from celery import Celery
from app.config import REDIS_URL
from app.observability import init_sentry
import logging

logger = logging.getLogger(__name__)

# Before the app is built, so an exception while Celery is wiring itself up is
# still reported. This is the process whose failures cost a rep their work.
init_sentry("worker")

# if not REDIS_URL or "localhost" in REDIS_URL:
#     raise RuntimeError(f"REDIS_URL is misconfigured: {REDIS_URL!r}")
if not REDIS_URL:
    raise RuntimeError(f"REDIS_URL is misconfigured: {REDIS_URL!r}")

celery_app = Celery(
    "sunroom",
    broker=REDIS_URL,
    backend=REDIS_URL,
    include=["app.tasks"]
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    task_track_started=True,
    broker_connection_retry_on_startup=True,  # suppress deprecation warning
)