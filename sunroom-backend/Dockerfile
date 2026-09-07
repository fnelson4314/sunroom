# The FastAPI API and the Celery worker. ONE image, two commands — they import
# the same `app` package, so a second image would only be a second thing to keep
# in step. docker-compose.yml supplies the command per service.
FROM python:3.12-slim

# PYTHONUNBUFFERED so logs appear as they happen rather than when a buffer
# fills; a worker that looks silent for two minutes is indistinguishable from a
# worker that has hung.
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /srv

# Requirements first, so a code edit does not re-resolve the dependency tree.
# numpy and pillow both ship manylinux wheels, so no compiler is needed here —
# if that ever stops being true this build fails loudly rather than silently
# producing a slower image.
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Only what the services actually import. tools/ and tests/ are development
# harnesses, and sunroom-3d/ is its own image.
COPY app ./app

# Run as a non-root user. Nothing here writes to the image at runtime — the
# JWKS cache is the one file the app would like to write, and it degrades to a
# network fetch without it (see the JWKS notes in CLAUDE.md).
RUN useradd --create-home --uid 10001 sunroom && chown -R sunroom:sunroom /srv
USER sunroom

EXPOSE 8000

# Overridden for the worker in docker-compose.yml. No --reload: that is a
# development affordance and it also spawns the child interpreter that has
# already caused a wrong-interpreter incident on the dev workstation.
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
