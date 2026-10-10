# Deploying to Railway

Four services in ONE Railway project, so they share a private network and can
reach each other by service name.

**Deployed and working, 2026-09-07** — project `incredible-light`, API at
https://sunroom-backend-production.up.railway.app. Everything below is a record
of what was actually done, including four things that bit on the way.

## Four gotchas, all of which cost a wrong deploy

1. **`railway up` uploads the LINKED directory, not your shell's cwd.** The link
   is recorded globally (`~/.railway/config.json`) against the directory where
   `railway link` was run. Linking from `sunroom-backend/` and then `cd`-ing to
   `sunroom-3d/` still uploaded `sunroom-backend/` — so the renderer service
   built and ran the FastAPI image. Run `railway link` from INSIDE the directory
   you mean to deploy, once per service.
1b. **`railway up <PATH>` needs `--path-as-root`, and without it fails in a way
   that names the wrong culprit.** Bare `railway up <PATH>` roots the archive at
   the LINKED project directory and treats the path as a folder INSIDE it, so
   the upload arrives as `./sunroom-backend/` with an EMPTY root. Railway then
   finds no Dockerfile, silently ignores `railway.json`'s `"builder":
   "DOCKERFILE"`, falls back to Railpack and dies with "Railpack could not
   determine how to build the app" plus a list of supported languages — which
   reads like a language-detection problem and is actually a directory-shape
   problem. The build log prints the tree it analysed; that tree is the tell.
   Both api and renderer failed this way on 2026-09-07.

   `--ci` hides all of it behind "Deploy failed". Get the reason with:

   ```
   railway logs --build --lines 60 -s <service> <deployment id>
   ```

   The deployment id is the `id=` in the Build Logs URL `railway up` prints.

   This is also the nixpacks-fallback risk that parked the `.railway/railway.ts`
   migration in docs/TODO.md, arriving by a different door: any time the Dockerfile
   is not at the archive root, the builder choice in `railway.json` is moot.

2. **Pin `PORT=3001` on the renderer.** Railway injects `PORT=8080` otherwise,
   the server obeys it (`process.env.PORT || 3001`), and `RENDERER_3D_URL`
   pointing at 3001 then fails with a bare `Connection refused`. Pinning it
   makes the port deterministic across redeploys; leaving it unset means the
   next redeploy silently moves the service.
3. **The pre-existing `Redis` had a volume but NO deployment.** Its `REDIS_URL`
   variable still existed, so everything looked configured while the worker
   retried `Name or service not known` forever. `railway redeploy` answered "No
   deployment found for service". Fixed by provisioning a fresh Redis and
   pointing both services at it with the reference `${{Redis-HGT6.REDIS_URL}}`,
   which survives credential rotation. The old husk is still in the project,
   Offline, and can be deleted.
4. **The worker's start command has no CLI flag.** Both `api` and `worker` build
   the same Dockerfile from the same directory, so `railway.json`'s start
   command would have made the worker a second API. Set it through the GraphQL
   API instead:

   ```
   railway api 'mutation { serviceInstanceUpdate(
     serviceId: "<worker service id>" environmentId: "<env id>"
     input: { startCommand: "celery -A app.worker.celery_app worker --loglevel=info --concurrency=2" }) }'
   ```

## What was verified after deploying

- `GET /docs` -> 200; `GET /sessions/mine` with no token -> **401**
- API logs do NOT say "AUTH IS OFF", and DID print the CORS warning, which is
  the reminder that `CORS_ORIGINS` is still unset
- worker: `Connected to redis://...@redis-hgt6.railway.internal:6379` and
  `celery@... ready`, with `generate_sunroom` and `refine_render_task` registered
- renderer: `3D renderer listening on :3001` / `Puppeteer browser ready`, and
  **no public domain**
- **a free composite end to end**: `POST /generate/preview` returned 200 in 5.7s
  with a real 587KB JPEG, camera fit identical to the local renderer
  (reprojErr 5.4px, groundErr 3.9px, drawn 12x10ft). No AI credits.

## A real generation ran in production, 2026-09-07

Session `322b6521` (10x12ft patio cover), through the deployed UI end to end:
task received -> photo resized + uploaded -> mask uploaded -> **3D render over
the private network** -> prompt built -> gpt-image-2 succeeded (111s) -> masked
re-lock applied -> Topaz 2x upscale (9s) -> **checkpoint V12 saved** -> task
succeeded in **148.8s**.

The row the deployed worker wrote is correctly paired: `status=complete`, size
columns 10/12/7, `total_price` 30444 matching the active checkpoint's, render
matching, `render_key` present, and the checkpoint's `draft_state` holding the
roof-only config (120x144in) that produced it.

### Two traps that cost a wasted run each

**1. The services were still wired to an OLD GitHub repo.** `sunroom-backend`
and `sunroom-celery` both had `source.repo = fnelson4314/sunroom-backend` from a
previous deployment. Every redeploy — INCLUDING one triggered merely by changing
a variable — rebuilt from that repo with RAILPACK and silently discarded the
image uploaded by `railway up`. The tell was in the traceback: `/app/.venv` and
Python 3.13 (a RAILPACK build) where this Dockerfile uses `/srv` and 3.12, and a
`[tasks]` list missing `refine_render_task`. The failure surfaced as
`TypeError: generate_sunroom() got an unexpected keyword argument
'roof_only_width_in'` — months-old code that predates roof-only support.

It also explains the "stale cache" symptoms chased earlier: `/openapi.json`
listing the deleted `/sessions/salesperson/{id}` route, and a Supabase key that
appeared not to apply. **Check `source.repo` before blaming the edge cache:**

    railway api 'query { project(id: "<id>") { services { edges { node { name
      serviceInstances { edges { node { builder source { repo } } } } } } } } }'

Disconnect with `railway api 'mutation { serviceDisconnect(id: "<serviceId>") { id } }'`,
then `railway up` is authoritative.

**2. Rotating a token in `.env` does not update Railway.** After the Replicate
rotation the deployed worker got `401 Unauthorized` from
`api.replicate.com` on every attempt. Fingerprinting both values (never printing
them) showed Railway held a different token, and probing `/v1/account` proved
which: local 200 VALID, Railway 401 REJECTED. Every secret lives in TWO places
and rotation means updating both, then forcing a deploy.

**Retry is wasteful on an auth failure.** That 401 retried the WHOLE pipeline
four times, re-rendering the 3D composite each attempt (`484521b`, `485046b`,
`484714b`) before failing identically. A 401 will never succeed on retry; worth
either not retrying it or resuming after the composite. It cost nothing in AI
credits — Replicate never ran the model — but it burned four renderer runs.

## Railway's edge CACHES responses — verify with a cache-buster

After rotating the Supabase key, `/share/<valid token>` returned 404 on the
deployed API while the identical query returned the row locally. Two things were
happening at once and each hid the other:

- **The running process still held the PRE-ROTATION key.** Setting the variable
  did not restart it. A fresh `railway up` fixed it. Setting a secret is not the
  same as deploying it — after any secret change, force a deploy and re-verify.
- **The edge served stale responses.** `/openapi.json` listed the OLD pre-auth
  route set (including `/sessions/salesperson/{id}`, deleted in August) and
  omitted `/generate/preview` — a route that had just answered a live request.
  `/catalog/full` returned a cached 200 with 41KB of data; the same URL with
  `?cb=<random>` returned 401. A cached 200 looks exactly like success.

So: append a cache-busting query param when checking a deploy, and never trust
`/openapi.json` as evidence of what is running.

## CORS cannot be enforced from the app on Railway

`CORS_ORIGINS` is set and the app honours it — but Railway's edge proxy
(`Server: railway-hikari`) **overrides `access-control-allow-origin` with `*`**
on the way out. Proven rather than assumed: the SAME image with the SAME
`CORS_ORIGINS`, run locally with no Railway in front, echoes the allowed origin
and sends NO header for a disallowed one; through Railway both come back `*`.
An `OPTIONS` to a path the app does not even serve returns 200 from
`railway-hikari`, so the edge answers preflights itself.

How much this matters: **less than it looks, but it is not nothing.** This API
authenticates with an `Authorization` header, not cookies, so a browser will not
attach a rep's credentials to a cross-site request — a malicious page cannot
read a token it has no access to. CORS here was defence in depth, not the
control keeping anyone out. Treat CORS as UNAVAILABLE on this platform and do
not rely on it; the controls that do work are the bearer token,
`load_owned_session`, and the rate limiter.

## The web frontend (Vercel)

Live at **https://sunroom-henna.vercel.app** (aliases
`sunroom-sightline6.vercel.app`), deployed from the prebuilt `dist-web`.

**Vercel silently ignored `rewrites`; only the low-level `routes` API worked.**
`vercel.json` WAS being read as config — it 404s as content, and `cleanUrls`
appeared to apply — yet `/session/<uuid>` 404'd through three attempts: a
`:id` pattern, a named-group regex, and finally a `/(.*)` catch-all that did not
fire even for a nonsense path. The config that works:

```json
{ "routes": [
  { "handle": "filesystem" },
  { "src": "/session/[^/]+/?", "dest": "/index.html" },
  { "src": "/([^/.]+)/?", "dest": "/$1.html" },
  { "src": "/(.*)", "dest": "/index.html" } ] }
```

`filesystem` first so real assets win; then the dynamic route to the SPA shell
(the export writes it as the literal file `session/[id].html`, which no rewrite
destination will resolve); then clean URLs; then a catch-all.

**Why this is not cosmetic:** Expo Router navigates to `/configure`, not
`/configure.html`. Before this config, EVERY extensionless route 404'd on a
plain static host. In-app navigation is client-side so it looks fine — the
breakage only appears when a rep refreshes the page or opens a shared session
link, which is exactly what a customer link is.

Verified live: `/`, `/login`, `/configure`, `/quote`, `/editor`, `/camera`,
`/admin`, `/session/<uuid>` and the JS bundle all 200; the app boots and reaches
the Railway API cross-origin.

## Services

| Railway service | root directory | start command |
| --- | --- | --- |
| `Redis-HGT6` | — | Railway's Redis plugin, not a container of ours |
| `renderer` | `sunroom-backend/sunroom-3d` | image default (`node server.js`) |
| `sunroom-backend` | `sunroom-backend` | `python -m uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
| `sunroom-celery` | `sunroom-backend` | `celery -A app.worker.celery_app worker --loglevel=info --concurrency=2` |

These are the LIVE service names, read back off the project on 2026-09-07. This
table used to say `api`, `worker` and `redis`, which are the roles, not the
names — and `railway up --service api` deploys nothing, because no such service
exists. `.vscode/tasks.json` passes these names explicitly.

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
RENDERER_3D_URL = http://renderer.railway.internal:3001   # pin PORT=3001 on the renderer too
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
  docs/DEPLOYMENT.md §4a.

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
