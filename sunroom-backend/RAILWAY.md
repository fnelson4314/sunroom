# Deploying to Railway

Four services in ONE Railway project, so they share a private network and can
reach each other by service name. Nothing here has been run against Railway yet
— the images and their wiring were verified locally with `docker compose` (see
DEPLOYMENT.md §2a). Treat this as the runbook to follow, not a record of a
deploy that happened.

## Services

| Railway service | root directory | start command |
| --- | --- | --- |
| `redis` | — | Railway's Redis plugin, not a container of ours |
| `renderer` | `sunroom-backend/sunroom-3d` | image default (`node server.js`) |
| `api` | `sunroom-backend` | `python -m uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
| `worker` | `sunroom-backend` | `celery -A app.worker.celery_app worker --loglevel=info --concurrency=2` |

`api` and `worker` build the SAME Dockerfile and differ only by start command —
set the worker's command in its service settings, overriding `railway.json`.

**`$PORT` is not optional.** Railway assigns the port and routes to it; a
service hardcoded to 8000 gets no traffic. The renderer reads `PORT` already
(`server.js`: `process.env.PORT || 3001`), so it needs nothing.

## Environment

Set on BOTH `api` and `worker` — they each read `.env` at startup and the worker
imports config through `tasks.py`:

```
SUPABASE_URL, SUPABASE_SERVICE_KEY, REPLICATE_API_TOKEN, OPENAI_API_KEY,
API_KEY, AUTH_ENABLED=true, FLUX_REPAINT_MODE=gpt, GPT_IMAGE_MODEL,
GPT_IMAGE_QUALITY, NUM_VARIATIONS, FINAL_UPSCALE, OVERGEN_FILTER
REDIS_URL       = ${{Redis.REDIS_URL}}
RENDERER_3D_URL = http://renderer.railway.internal:3001
CORS_ORIGINS    = https://<the web bundle's origin>
```

Two of those are the ones that bite:

- **`RENDERER_3D_URL` must be the internal hostname**, not a public URL. Sending
  every composite out through the internet and back is slow and needless, and
  the renderer has no auth of its own — it should not be publicly reachable at
  all. Give it no public domain.
- **`CORS_ORIGINS`** — unset means `*`. The API logs a warning at boot when
  `AUTH_ENABLED=true` and it is still `*`; that warning is the reminder.

## The frontend

`EXPO_PUBLIC_API_URL` is inlined at BUILD time, so it is baked per bundle:

```
EXPO_PUBLIC_API_URL=https://<api public domain> npx expo export -p web
```

Host the output on any static host. A bundle built without it points every
device at the building machine's own localhost.

## Order

1. Redis plugin first — `api` and `worker` will not boot without `REDIS_URL`.
2. `renderer`, with NO public domain. Note its internal hostname.
3. `api`, with a public domain. Check the logs: it should NOT print
   "AUTH IS OFF", and should not print the CORS warning once origins are set.
4. `worker`, same env, worker start command. Its log must show
   `Connected to redis://...` and `celery@... ready`, and register
   `app.tasks.generate_sunroom`.
5. Build and host the web bundle with `EXPO_PUBLIC_API_URL` set.

## What to check before letting a rep near it

- `GET /docs` on the api domain answers.
- A free preview (`/generate/preview`) returns a composite — this proves the
  api → renderer hop over the private network, and costs nothing.
- One real generation completes, proving api → redis → worker → renderer → AI.
- The renderer has no public domain.
- `python tests/test_auth.py` logic aside, sign in as a NON-admin and confirm a
  session belonging to another rep 404s — the same probe recorded in
  DEPLOYMENT.md §4a.

## Known costs and limits

- The renderer image is ~3.34GB, essentially all official Puppeteer base. Builds
  and cold deploys are slow because of it. It is the price of a known-good
  Chromium; slimming it means owning the system-library list yourself.
- `renderer` and `worker` must be ALWAYS ON. Celery cannot receive a job while
  asleep, and a sleeping renderer stalls the first generation of the morning.
- The API rate limiter is Redis-backed, so several `api` replicas share one
  budget. It degrades to per-process if Redis is unreachable.
- Replicate/OpenAI spend per render dwarfs the hosting bill. `NUM_VARIATIONS`
  multiplies it; `FINAL_UPSCALE=false` drops the Topaz call.
