# AGENTS.md

This file provides guidance to Codex (Codex.ai/code) when working with code in this repository.

## Where new files go (standing rule, 2026-10-05)

Never create a file in a root folder or "for now". Pick its home first; if none fits, ask.

- Frontend checks: `sunroom-app/tests/<name>.test.mjs`, fixtures in `sunroom-app/tests/fixtures/`
- Backend checks: `sunroom-backend/tests/test_<name>.py`; renderer checks: `sunroom-backend/sunroom-3d/tests/`
- Measurement, data and maintenance scripts: `sunroom-backend/tools/` (output in a named subfolder)
- Build/dev scripts: `sunroom-app/scripts/`; workstation helpers: `scripts/`
- Migrations: `sunroom-backend/migrations/`; notes, plans and audits: `docs/`
- Scratch output (probe renders, debug images, temp scripts): outside the repo
- The repo root holds only README, CLAUDE.md, AGENTS.md, DESIGN.md, PRODUCT.md and config dotfolders

## Monorepo Structure

This repo has three sub-projects:

- **`sunroom-app/`** — React Native / Expo mobile + web frontend
- **`sunroom-backend/`** — FastAPI backend with Celery async task queue
- **`sunroom-backend/sunroom-3d/`** — Node.js / Express headless renderer (Three.js via Puppeteer, port 3001)

Inside `sunroom-backend/` (tidied 2026-08-27 — the root was 72 entries, mostly
one-off debug logs and A/B output from the render saga; all of it is still in
git history):

```
app/          the service — routers, tasks, prompt builder, auth
sunroom-3d/   the renderer, with its own tests/
tests/        runnable checks (no framework, no credits, plain asserts)
tools/        measurement + A/B scripts
```

`tests/` and `tools/` put the repo root on `sys.path` themselves, so run them
from `sunroom-backend/`: `python tests/test_auth.py`, `python tools/comp_only.py`.
`sunroom-backend/README.md` has the per-file table.

## Dev Commands

Four processes run in separate terminals: API, Celery worker, 3D renderer, Expo.
Redis runs as an automatic Windows **service** (not a terminal).

### Frontend (`sunroom-app/`)

```bash
npm start          # Expo dev server
npm run android    # Android emulator
npm run ios        # iOS simulator
npm run web        # Web browser
```

### Backend (`sunroom-backend/`)

```bash
# API server
python -m uvicorn app.main:app --reload

# Celery worker (required for AI generation)
# NOTE: on Windows use --pool=solo (prefork doesn't work); the module is
# app.worker.celery_app. Celery does NOT autoreload — restart it after editing
# tasks.py / prompt_builder.py / routers.
celery -A app.worker.celery_app worker --loglevel=info --pool=solo

# 3D renderer service — run from sunroom-backend/sunroom-3d/
node ./server.js
```

> **The renderer is NOT run with `--watch`.** It used to be; it isn't any more.
> Never assume a `server.js` edit has taken effect — it is loaded once at process
> start and the user restarts it by hand.

### Restart rule — ALWAYS tell the user what to restart

After making changes, **end the response with an explicit restart line** naming
every process that must be restarted for those edits to take effect, or state
plainly that nothing needs restarting. Do not leave the user to work it out, and
do not say "restart the services" — name them. Getting this wrong silently
produces a render from stale code, which reads as "the fix didn't work" and
costs a whole debugging round trip.

| Edited                                                                                                       | Restart                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sunroom-3d/scene.html`                                                                                      | **Nothing.** Re-read from disk on every render (`setCacheEnabled(false)`), so edits apply to the next generate.                                                               |
| `sunroom-3d/server.js`, `pnp.js`                                                                             | **3D renderer** (`node ./server.js`). Loaded once at process start. A stale `server.js` makes the PnP camera and the drawn geometry disagree — the structure tilts/misaligns. It also DROPS anything new the response carries (`visibleWalls`, `doorSpots`), and those degrade silently, so the only symptom is a prompt identical to the one before the feature existed. |
| `app/tasks.py`, `app/prompt_builder.py`, `app/judge.py`, `app/replicate_service.py`, anything Celery imports | **Celery worker.** It does NOT autoreload.                                                                                                                                    |
| `app/routers/*`, `app/main.py`, `app/database.py`, `app/auth.py`                                             | **API server** (uvicorn `--reload` picks these up on its own) **and the Celery worker** if the worker imports the same module.                                                |
| `sunroom-backend/.env`                                                                                       | **API server AND Celery worker** — both read it at startup. See the env trap below; a restart is necessary but not always sufficient.                                          |
| `app/auth.py`, `app/config.py`                                                                               | **API server AND Celery worker.** `AUTH_ENABLED` is read at import; the worker imports config through `tasks.py`.                                                             |
| `sunroom-app/**`                                                                                             | **Nothing, IF the rep is on the Expo dev server.** Fast-refresh. A state-shape change may need the configurator screen reopened so hooks re-initialize. **On the WEB app it is not live until it is rebuilt and redeployed** — see the row below.                                                        |
| `sunroom-app/**`, and the rep uses the deployed WEB app                                                      | **Re-export and redeploy**: `EXPO_PUBLIC_API_URL=https://<api host> npm run export:web`, then `vercel deploy --prod` from `dist-web`. Nothing deploys from git (`web-host/README.md`), and `dist-web/` is a checked-in ARTIFACT — pushing a source fix changes it not at all. This cost a full round trip on 2026-09-19: a pricing fix was pushed, the rep re-tested the same session on the live site, saw the identical wrong price and reported the fix did not work. The committed bundle was six days old and built against localhost. **When the fix is for a rep working in the field, say which of these two they are on.** |

> **A feature that "did not show up" is stale-process OR dropped-field, and the
> logs now say which.** Every render prints
> `[render] visible walls: B+C | door spots: B@0.041` on the renderer side, and
> Celery prints `renderer reported: visibleWalls=[...] doorSpots=[...]` right
> before it builds the instruction. No renderer line at all = it never
> restarted; spots present but no position sentence = Celery is stale; spots
> absent from a restarted renderer = the field is being dropped on the way out.

> **Scope traps in `server.js` / `scene.html` (2026-09-01).** Both files are one
> long module, and a `const` added near a related line is easy to put in the
> wrong function or below its first use. Two `ReferenceError`s in one session
> came from exactly that: `roofOnly` declared inside `parseConfig` but read in
> the render handler, then declared below the roof-rise block that reads it. The
> renderer only fails when a render runs, so `node --check` will not catch it.
> When you add a `const` to either file, confirm the declaration and every use
> sit in the same function, with the declaration first.
>
> **It happened a third time (2026-09-03), to a FUNCTION.** `function
> visibleWalls` went in at column 0 — so it looked module-level — but landed
> between `function parseConfig` and that function's closing brace, which scopes
> it to `parseConfig`. JS ignores indentation. The render drew the whole
> composite and then threw `[render] error: visibleWalls is not defined`.
> Indentation is not scope in this file: check which braces you are actually
> inside, and note that a hand-listed pass-through (see the `/render` response
> note in the test list) is the same class of "looks fine, silently drops
> something" bug. `node tests/test_visible_walls.js` now guards both.

> **`.env` TRAP — cost a whole session of mis-attributed bugs (2026-08-23).**
> `FLUX_REPAINT_MODE` is a module-level constant read once at import
> (`app/tasks.py:58`), and `load_dotenv()` (`app/config.py:13`) is called WITHOUT
> `override=True` — so a real environment variable beats `.env` forever. A server
> launched from a shell that exports `FLUX_REPAINT_MODE` will never pick up the
> `.env` value, no matter how many times it restarts.
>
> A stale server was found sending `kontext` while `.env` said `gpt`: composites
> drew the old door hardware and glass, the repaint ran FLUX Kontext instead of
> gpt-image-2, and `build_gpt_instruction()` was never called at all. **Verify the
> mode the SERVER is using, not the one `.env` claims** — render a session through
> `/generate/preview` and through `tools/comp_only.py` and compare glass tone; they must
> match.

No formal test suite, but there are real runnable checks — no AI credits, and only
`tests/test_gpt_ratio.py` needs the network:

```bash
# Backend — run from sunroom-backend/ (they add the repo root to sys.path themselves)
python tests/test_auth.py               # identity, roles, ownership isolation
python tests/test_checkpoints.py        # restore points: pairing + copy-back
python tests/test_gpt_prompt.py         # gpt prompt: colour, kneewall, door, door_t
python tests/test_prompt_builder.py     # the older long-prompt builder
python tests/test_restore_unchanged.py  # refine edits stay where asked
python tests/test_mask_opacity.py       # the re-lock may never blend a drawn pixel,
                                        # and must hold a member the model misplaces
python tests/test_roof_only_posts.py    # a cover's posts as the worker derives them
                                        # from a draft (front row + each side)
python tests/test_gpt_ratio.py          # gpt-image-2 still takes our ratios (NEEDS NETWORK)

# 3D renderer — run from sunroom-backend/sunroom-3d/
# (all of them: `for t in tests/*.js; do node "$t"; done`)
node tests/test_header_align.js
node tests/test_pnp_synth.js            # every camera solver, synthetic truth
node tests/test_visible_walls.js        # what the prompt is allowed to describe:
                                        # back-facing walls, door positions, the
                                        # wall partition, and TWO structural
                                        # guards on server.js itself (see below)
node tests/test_roof_edge_height.js     # under-existing: build to the taller
                                        # click; the clip line's house-side end
                                        # is the drawn top corner, not the header
node tests/test_studio_wing.js          # renders scene.html in Puppeteer
node tests/test_cover_siding.js         # roof only: a vinyl/hardieboard wing shows
                                        # horizontal lap courses, not a blank sheet
node tests/test_cover_edges.js          # roof only: studio rake boards and their
                                        # slope, the rise going DOWN for a studio and
                                        # UP for a gable, and a solid gable being one
                                        # unbroken sheet
node tests/test_cover_posts.js          # roof only: the posts the camera SEES, and
                                        # an odd row across the gable end (frontPosts)

# Frontend — run from sunroom-app/
node tests/units.test.mjs
node tests/animation.test.mjs
node tests/blockers.test.mjs                # generate/preview gating rules
node tests/pricing_labels.test.mjs          # gable pricing + camera point labels
node tests/session_revisit.test.mjs         # reopening a saved design seeds the flow
node tests/rep_stats.test.mjs               # admin dashboard: undecided deals are not losses
node tests/offline_queue.test.mjs           # offline drafts: dedupe + permanent vs retryable
node tests/ftin.test.mjs                    # feet+inches inputs: inches default 0, exact round trip
node tests/capture_restore.test.mjs         # reopening a capture: exact round trip, shapes distinct
node tests/roof_only.test.mjs               # patio cover: post count + spacing (studio
                                        # off the width, gable off the projection),
                                        # billed roof area, solid panel counts
node tests/line_switch_pricing.test.mjs     # switching the product line: the old line's
                                        # add-ons and siding stop being priced, and
                                        # are still there when you switch back
node tests/line_switch_e2e.test.mjs         # the same switch through the REAL hook:
                                        # hydrate a saved design, tap the other
                                        # line, read the summary the rep reads
```

> **Two of those checks are STRUCTURAL, not behavioural** — they read `server.js`
> as text, because the bugs they catch cannot be caught any other way:
>
> - `visibleWalls()` must be at MODULE scope. The first version went in at column
>   0, so it LOOKED top-level, but landed between `function parseConfig` and that
>   function's closing brace. JS ignores indentation, `node --check` passes, and
>   the renderer only throws once a render actually runs — after the composite is
>   already drawn. That is the third instance of this class in this file.
> - The `/render` response must FORWARD the whole result object. It used to
>   hand-list its fields in three places (two destructures plus `res.json`), so
>   `doorSpots` was added to `render3D`'s return and reached the backend from
>   none of them. The renderer computed the door position correctly on every
>   render and dropped it, and because a missing field degrades silently the only
>   symptom was a prompt identical to the one before the feature existed. Two
>   restarts and a direct-call harness all missed it.
>
> Both were mutation-tested: put the bug back and the check fails while
> `node --check` still passes.

Measurement tools, not tests — all free, no AI credits (2026-08-24/25):

```bash
# From sunroom-backend/
python tools/comp_only.py <sid> out.jpg   # ONE composite, no AI — the workhorse
python tools/measure_kneewall.py          # how much kneewall each render kept
python tools/ab_fidelity.py <sid> <model> # A/B repaint models (COSTS CREDITS)

powershell -NoProfile -File scripts/ports.ps1   # what's running; -Kill to stop it
```

`tools/comp_harness.py` holds the ONE renderer-payload builder every harness imports.
Do not hand-copy it again — AGENTS.md documents three separate bugs caused by a
harness getting that payload slightly wrong (mountHeight units, solid styles,
repaintMode).

`.vscode/tasks.json` starts all four processes ("Start all", Ctrl+Shift+B).

Manual API testing hits `http://localhost:8000` directly.

## Environment Setup

> **Codex may read and edit `sunroom-backend/.env` directly** (user-granted,
> 2026-08-20). It holds the model/pipeline switches that most tuning work needs —
> `FLUX_*`, `REGIONAL_GLASS`, `NUM_VARIATIONS`, `OVERGEN_*`. Back it up first
> (`.env.backups/.env.bak-<date>`, a folder git and Docker both ignore), change only the keys in question, and never echo the secret
> values (`SUPABASE_SERVICE_KEY`, `REPLICATE_API_TOKEN`) into the transcript.
> Both the **API server and the Celery worker** read it at startup — an `.env`
> edit does nothing until both are restarted.

**Backend** — create `sunroom-backend/.env`:

```
SUPABASE_URL=
SUPABASE_SERVICE_KEY=
REPLICATE_API_TOKEN=
REDIS_URL=redis://127.0.0.1:6379
API_KEY=dev-key-123
# Auth (docs/DEPLOYMENT.md §1). false = every request is "dev-salesperson-1"; true =
# real Supabase accounts. Ownership filtering runs the SAME either way — only the
# identity source changes — so dev exercises the isolation logic daily. Auth on
# without SUPABASE_URL REFUSES TO START (fail closed). Read at startup by BOTH
# the API server and the Celery worker.
#
# NO JWT SECRET. This project signs with an ECC P-256 key (Settings → JWT Keys →
# CURRENT KEY) — ES256, asymmetric — so tokens are verified against the public
# keys at {SUPABASE_URL}/auth/v1/.well-known/jwks.json, derived not configured.
# The "Legacy HS256 (Shared Secret)" under "Previously used keys" is the
# PRE-ROTATION key; configuring it would verify nothing new sign-ins produce.
AUTH_ENABLED=false
LORA_SCALE=0.85
RENDERER_3D_URL=http://localhost:3001
NUM_VARIATIONS=1   # 1 = single render (default, no extra credits); set e.g. 5 for parallel variations
# AI repaint mode — "kontext" (2026-07-13, CURRENT DEFAULT): FLUX Kontext EDITS
# the 3D composite as an actual image. Material identity (glass/solid/transom/
# door) survives because the model sees it in pixels, instead of being re-guessed
# from text through a canny edge map — this replaced controlnet as the primary
# config-fidelity mechanism (A/B on a real composite: 6/6 kontext seeds held vs
# ~1-in-4 for canny). "controlnet" (flux-canny-dev) is kept as a fallback; "full"
# (flux-fill inpaint) disregards the composite — do not use for config fidelity.
# ACTIVE (2026-08-20): "gpt" — OpenAI gpt-image-2 edits the 3D composite. Chosen
# after a measured head-to-head: it held the drawn layout where EVERY FLUX
# Kontext variant (dev/max/pro) regularized a
# whole-wall door into windows. Needs OPENAI_API_KEY (Replicate proxies it).
# The prompt for this mode is SHORT on purpose — build_gpt_instruction(), ~270
# chars. The 1900-char Kontext instruction measurably HURT it in an A/B: that
# text is accumulated prohibitions from arguing with FLUX, and a model that
# follows literally spends attention on the constraints instead of the image.
FLUX_REPAINT_MODE=gpt
OPENAI_API_KEY=            # platform.openai.com — API billing is SEPARATE from ChatGPT Plus
GPT_IMAGE_MODEL=openai/gpt-image-2
GPT_IMAGE_QUALITY=high
# gpt-image-2 emits the source's own aspect ratio — `aspect_ratio` accepts 4:3,
# 3:4, 16:9 and explicit sizes, NOT just 1:1/3:2/2:3 (verified live 2026-08-21).
# run_gpt_image() therefore sends the source URL untouched, asks for its nearest
# ratio (GPT_IMAGE_RATIOS) and returns PNG — no letterbox, no crop, no JPEG
# round-trip. That was most of the chained-refinement ghosting. Check the
# assumption with `python tests/test_gpt_ratio.py` (no credits).
# Previous architecture, still selectable — KEEP THESE COMMENTED. In a .env the
# LAST assignment wins, so an uncommented line here silently overrides the gpt
# setting above and the whole pipeline runs the old model.
# FLUX_REPAINT_MODE=kontext
# FLUX_REPAINT_MODE=controlnet
FLUX_KONTEXT_MODEL=black-forest-labs/flux-kontext-pro
FLUX_CONTROL_USE_LORA=true
FLUX_CONTROL_LORA_SCALE=0.6
FLUX_CONTROL_GUIDANCE=40        # canny-mode only; raised from 30 (2026-07-13)
# Over-generate + fail-safe VLM filter (app/judge.py). Judge error/too-few →
# shows unfiltered. Judge model resolution was broken until 2026-07-13 (llava-13b
# 404s on the named Replicate endpoint; needs the versioned endpoint) — see
# app/judge.py _run_judge().
OVERGEN_FILTER=true
OVERGEN_POOL=8
# JUDGE_MODEL, OVERGEN_POOL — see app/tasks.py + app/judge.py
```

**Frontend** — copy `sunroom-app/services/config.example.ts` → `sunroom-app/services/config.ts` and fill in:

```
SUPABASE_URL=
SUPABASE_ANON_KEY=
API_KEY=dev-key-123
```

## Architecture

### Data Flow (Happy Path)

1. User photographs their house and taps perspective markers in `camera.tsx`.
   The point set depends on the wall count — see "Camera capture shapes" below.
2. Photo uploads directly to Supabase Storage (bypasses backend)
3. Multi-step configurator (`configure.tsx`) collects wall system, dimensions, materials, roof style, doors, options
4. `POST /generate/` enqueues a Celery task and returns immediately
5. Celery task calls the 3D renderer service → gets a preview composite + structure mask → runs the AI repaint (FLUX). The shared setup (prompt, resize, composite, mask) runs once, then the AI repaint is **fanned out into `NUM_VARIATIONS` parallel passes** (distinct seeds) → stores the list in `configurations.render_urls` (and the first in `render_url`)
6. Frontend polls `GET /generate/status/{session_id}` every 4 seconds (`generate.tsx`); status returns `render_urls`
7. Completed renders shown in `editor.tsx` as a swipe + thumbnail gallery (the selected one flows to the quote); pricing summary in `quote.tsx`

> **Checkpoints — restore points inside one session (2026-08-26).** Every
> completed generation appends an entry to `configurations.checkpoints` (jsonb)
> holding `{id, label, created_at, draft_state, render_urls, render_url,
> total_price, render_key}`, and `active_checkpoint` names the live one. The
> row's live columns ALWAYS mirror the active checkpoint, which is what keeps
> this small: quote, session detail, the PDF, the configurator and refine all
> keep reading `render_url` / `draft_state` / `total_price` and never learn
> checkpoints exist. Switching (`POST /sessions/{id}/checkpoints/{cid}/activate`)
> is a copy back onto those columns. One-time migration:
> `ALTER TABLE configurations ADD COLUMN checkpoints jsonb, ADD COLUMN active_checkpoint text;`
> — everything degrades to the old single-design behaviour without it.
>
> **The snapshot happens at generation COMPLETION, never before the next one
> starts.** `autoSaveDraft` fires on every flow-menu jump, so by the time the
> user presses Generate the row's `draft_state` is usually ALREADY the tweaked
> config — snapshotting there files the NEW configuration against the OLD render,
> and a checkpoint whose picture and price disagree is worse than no checkpoint.
> At completion the pairing is correct by construction. Same reason sessions that
> predate the feature are seeded on editor LOAD (`POST .../checkpoints`, idempotent):
> that is the last moment their render and config are still known to belong
> together. All the pure logic is in `app/checkpoints.py`; check with
> `python tests/test_checkpoints.py` (no DB, no credits).
>
> **Parallel variations:** `NUM_VARIATIONS` (backend `.env`, default `1`) is both the feature flag and the count — `1` = single render / no extra credits, `5` = five variations in parallel (~5× inference credits, ≈ same wall-clock). Requires a one-time migration: `ALTER TABLE configurations ADD COLUMN render_urls jsonb;` (the code degrades gracefully to single-render if the column is missing).

### Camera capture shapes (which points, and why)

Three capture geometries, each with its own solver in `pnp.js` and its own key in
`wall_corners` so they can never be read as one another:

| walls | key | points | solver |
| --- | --- | --- | --- |
| 1 (recessed nook) | `B` | 4 opening corners, coplanar | `solveCameraFlatAutoHeight` |
| 2 (L in a house corner) | `_5pt` | 4 wall corners + the near ground corner (+ optional 6th, the corner post TOP) | `solveCameraAutoFit` |
| 3 (flat house wall) | `_6pt` | 4 tracing the square where the room meets the house, then 2 ground flags | `solveCameraThreeWallAutoFit` |

**3-wall capture order** (user-specified 2026-08-25) — the first four match the
1-wall nook, so it is the same muscle memory:
top-left, top-right, bottom-right, bottom-left on the house; then the ground flag
where B meets C (right), then where A meets B (left). A = left side wall,
B = front (parallel to the house), C = right side.

**The two ground flags are not optional and cannot be derived** from the
configured depth. The four house points are COPLANAR and a 3-wall capture is
taken standing square-on to that plane — the near-fronto-parallel case, where
tilt and depth are ill-conditioned. Measured in `tests/test_pnp_synth.js`: dropping the
flags costs ~40x the corner error square-on (25px vs 1.7px at ±3px click noise).
1-wall gets away with four coplanar points only because a nook is drawn FLAT with
no depth; a 3-wall room's depth IS the structure. With the flags, 6 points solve
*better* than the shipping 2-wall L.

**Auto-fit is what stops it leaning.** The flags are ground truth for how far the
room projects; a depth typed into the form that disagrees with them has nowhere
to go but the camera. First real capture: 11ft typed vs ~15ft flagged, 15.2px
mean reprojection → 5.3px once the drawn footprint followed the flags.

The auto-fit's candidates must be scored the same way as the base (fixed
2026-09-01). `solveCameraThreeWallAutoFit` compared a height-swept base against
candidate footprints scored at one fixed height. That handicap is biased in the
worst direction, because a deeper room needs a taller, further camera, so at the
typed height every deep candidate scores badly. It shortlisted a mediocre
footprint, the refined error missed the `0.6 x base` gate, and auto-fit fell back
to the typed dimensions, so the function failed closed on the exact case it
exists for. Measured on a real capture (12x10ft typed, flags implying about
10x17ft): 10.35px became 1.80px, and the camera moved from 22ft outside the
room's left wall to a sensible position. It now scans two heights (the base's
solved height, and 1.35x that) on a coarser grid and gives only the top 3 a full
height sweep. That is 60 solver calls against the old 65, so it is cheaper as
well as more accurate.

A solve pinned to the end of the fov sweep means the clicked points do not
describe a rectangle in this photo. `plausibilityPenalty` cannot catch it,
because it starts at `fovY < 35` while the candidate list bottoms out at 40, so a
pose that wants a telephoto lens scores zero penalty and looks healthy. server.js
now warns about it. Read that line before blaming the geometry.

The AB/BC combo is guidance only on a 3-wall capture (user, 2026-08-31). All
three walls are drawn whatever it says, because from a yard position every one of
them is in front of the camera. It only picks which ground flag the labels call
the near one. It must not touch the tap order: `solveCameraThreeWall` maps each
index to a fixed world point, so reordering taps to suit the viewpoint would
mirror the whole footprint while every reprojection still looked correct.
`tests/pricing_labels.test.mjs` pins that.

Points are placed and dragged. A tap drops a point and hands it to the finger in
the same gesture, and touching a placed marker adjusts it. It used to run
`points.slice(0, i)`, which deleted that point and every one after it, so fixing
point 1 meant re-tapping all six. A crosshair spans the photo through the dragged
point, because a fingertip covers the pixel being aimed at and marker accuracy
feeds the solve directly (`test_pnp_synth.js`: 3px of click noise costs about
1.5px of corner error). Markers, guide lines and trace lines are all
`pointerEvents="none"` so the overlay stays the touch target. A child that
captured a touch would make `locationX` relative to itself, and the point would
jump.

**A 3-wall room is a rectangle**, so walls A and C are the same run.
`generateBlockers` refuses unequal ones (the first capture had 132in vs 144in,
which draws wall C a foot past the front wall and reads as detached walls), and
the auto-fit rescale sets both side walls to the fitted depth.

`solvePose()` is the shared LM pipeline behind all three solvers. There used to be
two near-identical copies and a third would have made it worse; `tests/test_pnp_synth.js`
pins it by requiring every solver to recover a noiseless capture EXACTLY (0.0px),
which is what makes it safe to refactor.

### Backend Routers (`sunroom-backend/app/routers/`)

| Router        | Prefix      | Responsibility                                 |
| ------------- | ----------- | ---------------------------------------------- |
| `catalog.py`  | `/catalog`  | Product lines, options, dimensions (read-only) |
| `sessions.py` | `/sessions` | CRUD sessions and drafts; `/mine` + `/all` (admin) session lists; checkpoint create/activate/rename |
| `generate.py` | `/generate` | Start generation, poll status, cancel; `/preview` (free 3D composite, no AI); `/refine` + `/refine/status` (follow-up edits) |
| `share.py`    | `/share`    | **The ONE unauthenticated route.** `GET /share/{token}` renders the customer's read-only page (render + size + price) as HTML, never JSON — a JSON endpoint invites "just one more field", and the risk here is a field the customer should not see. Tokens are minted/revoked by `POST`/`DELETE /sessions/{id}/share` |

Key services:

- `tasks.py` — Celery task `generate_sunroom` orchestrates the full pipeline
- `replicate_service.py` — model API wrappers (gpt-image-2, FLUX fallbacks)
- `prompt_builder.py` — Converts selected product options → AI prompt fragments
- `database.py` — Supabase client singleton
- `auth.py` — identity, roles and ownership. `require_identity` (used on EVERY
  route, it subsumes the old `require_api_key`) resolves to the dev id or a
  verified Supabase JWT depending on `AUTH_ENABLED`; `load_owned_session` is the
  ONE ownership check both routers go through. See docs/DEPLOYMENT.md §1.
- `checkpoints.py` — pure helpers for restore points (no DB, no I/O)
- `push.py` — one Expo push, fire-and-forget. No device registry: the token
  rides the generate request through to the task that finishes that render,
  because the only render anyone wants notifying about is the one they just
  asked for. Silent no-op without a token (see the EAS note in docs/TODO.md)

### Frontend Routing (`sunroom-app/app/`)

File-based routing via Expo Router v6. Key screens:

| File               | Purpose                                   |
| ------------------ | ----------------------------------------- |
| `(tabs)/index.tsx` | Session list / home                       |
| `camera.tsx`       | Capture house photo + perspective markers |
| `configure.tsx`    | 9-step product configurator               |
| `generate.tsx`     | Polling screen during AI generation       |
| `editor.tsx`       | View and share renders                    |
| `quote.tsx`        | Final pricing quote                       |
| `preview.tsx`      | Free 3D composite check before generating |
| `session/[id].tsx` | Session detail                            |
| `admin.tsx`        | Team stats (admin only): designs, quoted value, won value, win rate per rep. Aggregated client-side from `/sessions/all` — a stats endpoint would be a second definition of "what counts as a win" |
| `login.tsx`        | Sign in. Rendered by the gate in `_layout.tsx`, never navigated to, so there is no route around it. Only appears when the BACKEND says `auth_required` |

State for the configurator lives in the `useConfigureState` hook (multi-step form managing wall systems A/B/C, roof style, materials, doors, line items).

#### State rules learned the hard way (2026-08-24/25)

**An auto-save must never be able to overwrite a saved config with an empty
one.** `autoSaveDraft` is wired to `FlowNav`, which lives in the NAVIGATION
HEADER and is set once per `[navigation, currentStep]` — so it froze the FIRST
render's closure, whose `configure.state` is the empty default because the draft
has not hydrated yet. Opening a saved session and jumping via the flow menu
serialized an empty config over the row and DESTROYED it. Two completed sessions
were lost this way (`8b59c26f`, `89f67fd9`: renders and a five-figure total
intact, `draft_state` reduced to `_meta` plus defaults, named "Untitled
Configuration" because `sessionName` was still `""` at first render). Fixed twice
over: the handler reads the latest function from a ref, AND `autoSaveDraft`
refuses to overwrite an existing row with a config that has no product line and
no walls. Keep both — the guard is not redundant, it is the thing that makes the
next stale closure survivable.

**Never store only a DERIVED value when the raw input can't be recovered from
it.** `LineItemRow`'s sq_ft/lin_ft boxes kept width/length in LOCAL state and
persisted only the computed total, so leaving the step unmounted the row and the
numbers vanished while the checkmark and price survived. 12 sq ft is 3x4 or 2x6
or 1x12 — not invertible. Raw dims now live in `lineItemDims`, keyed by scope
(`<optId>`, `roof:<optId>`, `wall:<wallId>:<optId>`); all three call sites had
the identical bug.

**One source of truth for anything priced.** Gable/wing pricing is DERIVED at
pricing time from `walls[].gableGlass` (`gableLineFor`), not stored in
`wallAddOns`. The count used to live in two places and four setters had to keep
them in sync; `setWallUnits` didn't. A scan of 55 saved drafts found **14
undercharged by $42,920 total**, some by 4 and 6 panes, plus solid wings priced
at $0. Stored gable entries are now skipped, which auto-corrects old drafts.

**The ACTIVE product line decides what is priced, and switching lines prices
nothing of the old one** (2026-09-19). Wall dimensions are shared by both
builders on purpose, so "configure a three-season room, then switch the line to
a screen room for the same customer" keeps the footprint — the rep's own
workflow. Everything else is per builder: `wallAddOns` (transom glass, kneewall
glass, storm/Cambridge doors, underbuilds) belongs to the GLASS builder, and
`screenRoom` to the screen one. But both key their walls `A`/`B`/`C`, and
pricing walked `activeWalls()` (screen walls) against `state.wallAddOns[id]`
(glass add-ons, always) — so the screen room's summary charged glass transom and
glass kneewall at wall AREA apiece, on a screen with no control that could
uncheck them. `sidingSqFt` had the same shape: it read the glass builder's solid
sections whatever line was active, billing Bead Board for kneewalls the screen
room does not have. Both now go through `wallAddOnLines(state, allOptions)` /
`isScreenRoomLine(state)`, which is also what `buildGenerateParams` sends, so
the prompt cannot describe a glass transom on a screen room either. The parked
config is GATED, never deleted: flipping back must find the sunroom exactly as
it was, the promise `wallTypeByLine` already makes for the base wall type.
Saved quotes self-correct on open, the way the gable undercharge does.
`node sunroom-app/tests/line_switch_pricing.test.mjs`.

**Disabled controls explain themselves.** `generateBlockers()` returns the
reasons; `canGenerate()` is derived from it so the two can't drift.
`components/ui/BlockedNote.tsx` renders them. Rewriting that boolean into a list
is exactly where behaviour changes by accident — `tests/blockers.test.mjs` runs both
implementations across 720 states and asserts they agree.

**The flow context is filled going FORWARD; re-entry has to fill it too**
(2026-08-26). `DesignSession` (draftId, lastRender, furthestStep, photoUri) was
only ever populated screen by screen on the way OUT to a render, so opening a
saved session left it empty: FlowNav locked Design and Quote behind
`!lastRender`, its Configure jump carried `draftId: ""` (blank configurator, plus
a stray "Untitled Configuration" row from auto-save), and its Photo jump hit
camera's "no draftId = brand new capture" branch and called `resetSession` —
the reported "I can't go back to anything". One seeder, `enterSavedSession`,
is called at all three re-entry points (home's continue-draft, session detail's
two buttons, quote's own fetch). It ASSIGNS rather than merges, so opening a
render-less draft after a completed one cannot leave the previous design's
render behind the Design step, and it no-ops when the row is already active so
it can never overwrite a real `renderKey` mid-flow.
`node sunroom-app/tests/session_revisit.test.mjs`.

**Anything the quote prints must be derivable from the ROW, not only from nav
params.** The quote's line items came solely from a `priceBreakdown` param, so
arriving from a saved session showed one generic "Sunroom Installation" row
under a real total — the config was on the row the whole time in `draft_state`.
It now rebuilds with the SAME `buildPriceBreakdown` the configurator and PDF use
(no migration, old sessions work), and recomputes the TOTAL alongside it: a
stored `total_price` can predate a pricing fix (the gable undercharge
auto-corrects on load) and a total that disagrees with the rows above it is
worse than either. Same reason the editor stops forwarding its `totalPrice` /
`priceBreakdown` params once a checkpoint has been restored — they are the price
of whichever design it ARRIVED with.

**Home refetches on FOCUS, not mount.** It's a tab, so it stays mounted; a
mount-only effect fetched once at launch and never saw a completed generation.
The callback must be memoised or `useFocusEffect` loops.

**A draft row is only ever created on purpose** (user, 2026-09-01).
`autoSaveDraft` has two jobs and they are separate: keep the work, which it does
always by publishing to `DesignSession.draftState`, and write a row, which it now
does only when asked through a `create` flag. The flow menu was wired to the
second, so stepping back to the photo minted an "Untitled Configuration" nobody
asked for. Previewing did the same, because `handleGenerate` passed `create:
true` on both its branches instead of `create: direct`. Rows now come from an
explicit Save draft, or from Generate, which needs one to hang the render on. A
design that already has a row still gets updated on flow jumps, because dropping
that would silently lose edits made after a render on the way to Design or Quote.

A consequence: arriving at `generate.tsx` with no draft row is now the normal
path, so `createSession` carries `draft_state`. Without it the finished session
reopens blank, which is the failure the comment above that branch already warned
about.

**The capture belongs to the design, not to the camera screen.**
`DesignSession.capture` holds the plotted points and the settings they were
placed under: `wallCount`, `wallCombo`, `buildType`, `existingRoof`. The points
were always saved, in `_meta.wall_corners`, which is what generation reads.
Nothing ever put them back on screen, so reopening a design showed a bare photo
and the rep re-tapped every corner. Three rules, each learned from a break:

- The presets travel with the points. They decide how many points the capture has
  and which guide lines get drawn between them. Restoring six 3-wall points under
  a `wallCount` still at its default of 2 drew the 2-wall pattern over them, so
  lines `0-5` and `1-5` cut diagonally across the photo and the capture looked
  scrambled. The wall count is also derived from the capture's own key (`_6pt`,
  `_5pt` or `B`, the same mapping `_parse_capture` uses), and that outranks the
  stored preset. They are two records of one fact and only one can be wrong.
- A fresh capture's presets must survive draft hydration. The mount effect
  applies them, but `fetchDraft` is async and lands after it, so
  `hydrateFromDraft` put the row's older wall count back. A 3-wall capture then
  reached the renderer beside a 2-wall `wallData`, where scene.html's index
  fallback aliased two slots to the same spec and drew one wall twice, meeting
  itself at a corner. `applyCapturePresets()` now runs after both hydration
  paths.
- Only "New design" may wipe a design in flight. The camera's reset branch needs
  positive evidence: no row, and no photo in the session. It used to fire on a
  falsy `params.draftId`, and FlowNav sends `""` on a design's first jump because
  its row id did not exist when FlowNav read the context. FlowNav now navigates
  with the id the auto-save returned. Being too shy is also a bug: after a draft
  save the session still holds that design, so Home clears it at the source
  rather than the camera trying to infer it. `tests/session_revisit.test.mjs` pins
  both directions.

**A saved draft stores the photo, not a path to one.** The draft endpoints take
`house_photo_url`, and `configure.tsx` uploads once per photo, keyed by
`localId` so re-plotting overwrites rather than littering the bucket.
`_meta.photoUri` was never enough, because it is the capturing device's local
uri: a draft opened by a second rep showed no photo at all, and the OS empties
that cache under the first rep too. A failed upload never blocks the save, and
the backend only writes the column when the value is truthy, so an offline save
cannot blank a url an earlier one managed to store.

**`RENDER_KEY_FIELDS` decides whether anything has changed.** A field that
changes the picture belongs in it, and one that only changes the quote must stay
out. Two bugs compounded here: the roof-only footprint was missing, so nudging a
dimension produced an identical key, and Preview shared Generate's reuse branch,
so it returned the rep to the render they already had.

NOTHING reuses a render any more (see below), so the key no longer gates
navigation at all. It still has to be right: it rides onto the checkpoint, and it
decides which spend confirmation the rep sees. `roofOnlyOpts` is in it, so
toggling a solid gable or changing the post count invalidates the render.

**Generate always generates; nothing reuses a render** (user, 2026-09-02). An
unchanged `renderKey` used to short-circuit to the editor, so Generate doubled as
"take me back to my design" — and that cost the rep the one thing they sometimes
need, a second draw of the SAME configuration. gpt-image-2 is stochastic, a
render can come out wrong in a way no refine can talk it out of, and the only
workaround was nudging a dimension and putting it back to make the key move.

The button now reads **Regenerate** once a render exists, and the key survives
for two other jobs: it rides onto the checkpoint, and it picks the CONFIRMATION
wording ("Nothing has changed since your last render. Draw this same design
again?" vs "This replaces your current design render."). That modal is now the
only thing between a double-tap and a charge, which is why the unchanged case
gets its own sentence — a rep who sees "replaces your render" after changing
nothing reads it as a misfire and taps through.

Getting back to a render is NAVIGATION, and navigation is the flow menu's Design
step — one way to do it, not two. A footer "back to render" button would be a
second copy of FlowNav's editor jump (which awaits the autosave and carries the
right params), and it would only be honest while the key matches: the moment the
rep edits a dimension it means "back to a render of a different config".
`tests/session_revisit.test.mjs` pins that the destination depends only on which
button was pressed.

**Camera point labels are SHORT** (user, 2026-09-02). Reps know the terms, so a
point is named by the corner it IS, not described: `Top A`, `Bottom C`,
`Bottom AB`. A 3-wall capture reads Top A / Top C / Bottom C / Bottom A /
Bottom BC / Bottom AB, plus `Roof edge BC` / `Roof edge AB` under-existing. Three
things kept a qualifier and each has a documented mis-click behind it: the
near/far tag on the 2-wall ground flags, "outer fascia, not the ceiling" on
points 7-8, and the optional corner-post hint.

**A 3-wall capture has NO AB/BC combo** (user, 2026-09-02). server.js forces
`combo = "ABC"` on a `threeWall` payload and never reads `wallCombo`, so all
three walls were drawn whatever the rep picked — the question had no consequence,
and Step 1's hint had to spend two lines apologising for it. The picker is now
2-wall only, in both camera.tsx and Step1Setup. The near/far tag went with it;
"Bottom BC" identifies a flag from anywhere the rep is standing, which is more
than near/far managed. `tests/pricing_labels.test.mjs` asserts the 3-wall labels are
combo-INDEPENDENT — the function takes the combo and ignores it, and re-adding a
viewpoint branch fails the test.

**Home's session scope is a PICKER, not a toggle** (user, 2026-09-04).
`components/RepFilterSheet.tsx`: a search box, then All sessions and My sessions
(always visible, never filtered out by the query — they are the way back to a
whole view), then every salesperson from `/sessions/reps`. The old two-state
switch could only ever say "mine" or "everyone", so reaching one person's work
meant reading every row, and it changed the list the instant it was pressed.
"mine" still uses `/sessions/mine` (which takes no id and derives the owner from
the verified identity); anything else fetches `/sessions/all` and a specific rep
is filtered CLIENT-side on `salesperson_id` — the same field `admin.tsx` already
groups by, and for the same reason a stats endpoint was rejected there: a
`/sessions/by-rep/{id}` route would be a second definition of "whose session is
this". It is a `Modal`, not an OS picker, for the reason in the dialog rule above.

**NEVER use a browser/OS dialog for anything the app depends on** (2026-08-29).
`window.confirm`, `window.alert` and `Alert.alert` are all banned; everything
goes through `utils/confirm.ts` → `DialogHost` (mounted once in `_layout`) →
`ConfirmModal`. The reason is not styling: Chrome's dialogs carry a "prevent
this page from creating additional dialogs" checkbox, and ticking it ONCE makes
`window.confirm` return false forever without showing anything. That silently
killed the Exit button, and there was no way back to the home screen. A control
the user can permanently disable is not a control the app can depend on.
`notice()` replaces `alert()` for the same reason — a rep who ticked that box
would stop being told when a save failed.

**Anything gating the whole app must clear its flag on EVERY path** (2026-08-29).
`AuthProvider`'s bootstrap sets `loading`, and `AuthGate` renders a full-screen
spinner until it clears. It used to end with a bare `setLoading(false)` after two
un-timed network calls, so any throw rejected the async IIFE and the app spun
forever with only an unhandled rejection to show for it. Now: `try/finally`, a
6s `AbortController` deadline on the auth probe, and an 8s cap on
`getSession()` (which refreshes over the network and inherits every stall).
Worst case is a login screen, which is recoverable.

**401 and 503 need OPPOSITE responses and must not be collapsed** (2026-08-29).
401 = bad credentials, sign in again. 503 = the SERVER cannot verify right now,
the session is fine, and sending the rep to the login screen means they sign in
successfully and still see nothing. `services/api.ts` maps them separately, and
home shows the real message instead of a hardcoded "Is the backend running?" —
which was wrong in the exact case that mattered, a backend that was running and
answering. On a 401 it attempts ONE `refreshSession()`, and that helper is
**single-flight and never signs anyone out**: home fires several requests at
once, so one bad token produced several concurrent refreshes all contending for
supabase-js's auth lock, which hung the Sign in button. An interceptor that can
end the session can also bounce a rep out immediately after a successful login.

#### Redesign, 2026-10 (branch `claude/busy-meitner-oeuxfr`) — read with the table below

The second pass, aimed at "looks generated". The 2026-08 system stays; this
changed what it looks like and added the pieces below. `DESIGN.md` (gitignored,
on the workstation) predates it and does not describe it yet.

| File | Owns |
| --- | --- |
| `utils/appFonts.web.ts` | **Barlow**, bundled, on the web. The four names at the front of react-native-web's "System" stack (`-apple-system`, `BlinkMacSystemFont`, `Segoe UI`, `Roboto`) are declared as `@font-face` aliases of Barlow, so every Text gets it without a `fontFamily` anywhere, and anything that names its own family (the Feather icon font, the PDF markup) is untouched. Native keeps the platform font (`appFonts.ts` is a no-op twin) |
| `utils/webStyles.web.ts` | the brand-blue focus ring that replaces the browser's black one |
| `constants/Colors.ts` | adds `chrome` (the brand frame: app bar, quote cover, login panel; it IS `Brand.primary`, Champion blue or the demo's teal), `stage` / `stageDeep` (the neutral near-black behind a photo), `borderStrong` (control outlines), `primaryWash` (the pale selected wash, derived from the brand tint) |
| `constants/Typography.ts` | every size one point up: Barlow is narrower than the system faces |
| `constants/Theme.ts` | radii tightened to 6 / 9 / 14; pills only for round things |
| `components/AppHeader.tsx` | THE app bar, set as the Stack's `header`. A renderer for the `headerLeft` / `headerTitle` / `headerRight` options screens already set, so the per-key merge in `app/_layout.tsx` still works. `headerBrand: true` (home) shows the wordmark at every width. A screen opened from a link gets a Home back button, except flow screens, which have ExitToHome and its leave warning. On a saved design that changed since it was opened, that dialog offers Save changes / Discard changes / Stay (2026-10-11): discard writes back DesignSession's `baseline`, the row as opened, because the configurator has already auto-saved the edits. CLAUDE.md has the rules |
| `components/FlowNav.tsx` | inline tabs Photo / Configure / Design / Quote from 640px up, the old menu below that. Same `go()`, same gating |
| `components/configure/StepRail.tsx` | the configurator's steps: a text tab rail, or from 1080px a sidebar showing what is chosen on each step and what it adds. Replaced StepIndicator (the 1-9 bubbles). A step shows "needs info" only once the rep has moved past it |
| `components/ui/OptionChip.tsx` | choice tiles mark the pick with a RADIO and an outline, not a blue fill; `art` takes a drawing |
| `components/ui/Pictogram.tsx` | the wall-count plans on Setup, the patio cover's post plan on the Roof step, and the login panel's drawing (react-native-svg). The roof styles have NO drawings (user, 2026-10-11): reps know them by name |
| `components/ui/Stepper.tsx` | minus / count / plus, for small counts nudged from a default (a cover's posts); `step` keeps an odd count odd |
| `components/ui/ListGroup.tsx` | one surface with hairline rows: line items, roof and wall add-ons |
| `components/ui/Segmented.tsx` | one switch with N positions (home filters, deal status, before/after) |
| `components/ui/RatioImage.tsx` | an image sized to its own ratio (session detail, quote photos) |
| `components/ui/StatusBadge.tsx` | small square tags; only the moving statuses keep an icon |

Rules it followed, worth keeping: red is the wordmark's rule, the current flow
tab, the quote cover's bottom rule and destructive actions, nothing else; no
tracked-capital labels over sections (sentence case, weight does the work); a
selected thing gets an outline plus a mark (radio, check), never a fill alone;
one neutral near-black for the photo stages (editor, camera, generating),
`Colors.stage`.

**The frame is Champion blue, not navy** (user, 2026-10-11). The first version
put a deep navy (`#0B2142`) on the app bar, the quote cover and the photo stages,
and it read as someone else's brand. Champion's `Brand.chrome` is its primary
blue. **That navy is the DEMO's frame** (user, same day: the demo's teal "looks
really ugly", bring the old navy back there), so `chrome` is a per-brand field
again: demo = navy `#0B2142` frame, `#28579A` blue for what you press, copper
accent, named SIGHTLINE (the LLC). The blue also carries the quote's section headings and rules and the current
configurator step; the red rule under the quote's blue cover is how Champion's
own printed quotes open.

**Looking at the UI without the backend.** `node scripts/mock-api.mjs` serves
a catalog (the test fixture), a dozen sample sessions in every state with drawn
house photos, and a real saved configuration (`tests/fixtures/sample-draft.json`)
on :8000, the app's default API url, so `npm run web` has data on every screen.
`MOCK_AUTH=1` shows the login screen. `npm run preview:build` builds the same
thing as one Vercel deployment (Build Output API, the mock as a function under
`/api`): that is what `sunroom-redesign.vercel.app` is. It cannot reach real
sessions and needs no CORS change; production deploys are unchanged.

#### Design system (UI overhaul, 2026-08-23) — read before restyling anything

`DESIGN.md` is the written spec and is current. The code source of truth:

| File | Owns |
| --- | --- |
| `constants/Colors.ts` | Champion palette (UNCHANGED by the overhaul) |
| `constants/Typography.ts` | `FontSize`, `LineHeight`, `Overline`, `Numeric` (tabular figures) |
| `constants/Theme.ts` | `Space`, `Radius`, `Hairline`, `Shadow`, `Motion`, `Layout` |
| `components/ui/Button.tsx` | THE button (5 variants + `IconButton`, `onDark`) |
| `components/ui/Icon.tsx` | THE icon family (Feather via `@expo/vector-icons`) |
| `components/ui/Layout.tsx` | `Column` (820px cap), `StickyFooter`, `Divider` |
| `components/ui/Skeleton.tsx` | loading placeholders shaped like their content |
| `components/ui/FtInInput.tsx` | THE feet+inches field for anything stored in inches |
| `hooks/usePressScale.ts`, `hooks/useReducedMotion.ts` | motion primitives |

Screens must not hand-roll buttons, radii, spacing or icons. Before the overhaul
twelve screens each had their own button block with radii drifted to 8/10/12, and
~40 icons were text glyphs.

**Measurements are entered in feet and inches, stored in inches** (user,
2026-08-31). `FtInInput` takes and emits the same inch string every call site
already used, so no pricing, state shape or renderer payload sees feet. It uses
two boxes rather than one split box, because two inputs sharing a frame read as
one field with a stray line through it, and the pair is width-capped, because a
two-digit number stretched across a full-width field ends up far from its unit.
Inches show a real `0` once feet has a value. That zero is display only, so
backspacing it cannot store `"0"` and make an empty required field read as
answered.

It is used for wall width and height, the roof-only footprint, mount height, and
the line-item sq_ft and lin_ft boxes. It is deliberately not used for kneewall,
transom and chairrail heights, which are quoted in inches in the trade (user), or
for the per-unit width row, where up to twelve 52px boxes would double into a
mess.

**Web reality (both measured in the running app, 2026-08-23):**
- RN `Animated` on web is `requestAnimationFrame` on the JS thread. Anything that
  must move for MINUTES uses a platform animation instead — that is why the
  generate screen's spinner is an `ActivityIndicator` (CSS `@keyframes`) and not
  the hand-rolled ring it briefly had. See DESIGN.md's rAF Rule.
- `value.interpolate({...})` in a render body builds a new animated node each
  render and strands the running animation. Guarded by
  `node sunroom-app/tests/animation.test.mjs`.
- `Image` `resizeMode` + a FIXED height crops hard: a 4:3 render in a wide short
  box lost ~82% of the picture on the session screen. Size images by
  `aspectRatio`, and read the real ratio with `Image.getSize` (RNW's `onLoad`
  payload does NOT carry `source.width/height`) — renders come back at the source
  photo's ratio, which is 16:9 as often as 4:3.

### Sales-app features added 2026-08-27 (one migration)

Search + filter/sort chips and Archive on home, persisted quote discounts, the
editor's before/after slider, deal status + private note, the customer share
link, checkpoint compare, completion notifications, the admin dashboard, and the
offline draft queue. Every one degrades to its old behaviour without the columns
below, so the migration is not urgent — but nothing is persisted until it runs:

```sql
ALTER TABLE configurations
  ADD COLUMN archived boolean DEFAULT false,
  ADD COLUMN deal_status text,
  ADD COLUMN deal_note text,
  ADD COLUMN quote_inputs jsonb,
  ADD COLUMN share_token text;
CREATE UNIQUE INDEX IF NOT EXISTS configurations_share_token_key
  ON configurations (share_token) WHERE share_token IS NOT NULL;
```

Two rules these follow, both learned the hard way and both worth keeping:

- **`status` is the GENERATION state machine** (draft → queued → generating →
  complete). `archived` and `deal_status` are separate columns because a lost
  deal and an unfinished draft are different facts, and a session can be both
  complete and lost.
- **Nothing new goes in `draft_state`.** The configurator's auto-save rewrites
  that object wholesale, which has already destroyed two sessions — so the
  quote's discounts (`quote_inputs`) and the rep's private note (`deal_note`)
  get their own columns. `deal_note` is also NOT `notes`: that one prints on the
  customer's PDF.

See docs/TODO.md "Product feature backlog" for what each one does and what was left
out. Two items are deliberately part-done and say so there: remote push needs
`npx eas init`, and offline capture covers drafts but not yet the photo upload.

### Working with no signal (2026-08-27)

Reps sell in driveways an hour past the last cell tower, so the whole
appointment runs offline: photo, markers, configure, price, quote, PDF. Only two
things need a server and cannot be faked — the **AI render** (Replicate) and the
**3D composite preview** (server-side Puppeteer). Both are parked or explained
rather than failed.

| Piece | Rule |
| --- | --- |
| `services/offlineQueue.ts` | The queue. Two entry kinds: a `draft` (config only) and a `generation` (photo + config + the exact generate payload). ONE entry per design; a `generation` is never downgraded to a `draft` by a later auto-save — the newer config merges INTO it, so the render the rep was promised survives |
| `getFullCatalog` | Cached to AsyncStorage. It was memory-only, which made the configurator's first fetch a hard dead end offline. Home refreshes it on focus |
| `quoteDraft` (DesignSession) | Price + line items, so Quote opens with NO render behind it. The quote is the one thing an appointment cannot do without |
| `localId` (DesignSession) | One id per design across screens. The queue needs to tell "this design's config" from "this design's render" before either has a server id |
| `KEY_IDS` map | `localId -> serverId` for rows the flusher created. Without it, signal flickering back mid-appointment syncs one design as TWO rows |
| photo | Copied into `Paths.document` when parked. A capture lives in `Paths.cache`, which the OS empties under pressure — and it is the one input that cannot be re-entered later |
| `isNetworkError` | Decides parked-vs-failed. Wrong in one direction promises a render that never comes; wrong in the other kills the appointment on a red screen |

The flusher lives in `_layout.tsx` INSIDE the auth gate (a flush against a login
screen would 401 everything) and runs on launch, on app foreground, on the web
`online` event, on a 60s heartbeat, and after any successful session list.

`node sunroom-app/tests/offline_queue.test.mjs` pins the queue rules.

**Deletes and refines are deliberately NOT queued** — a queued delete would
destroy a row someone may have restored. They fail loudly at the time.

### Database (Supabase / PostgreSQL)

Key tables:

- **`configurations`** — sessions and saved drafts (`status`: `"active"` | `"saved_draft"` | `"completed"`)
- **`product_lines`** — wall systems (`2_inch`, `4_inch`, `6_inch`) with base prices
- **`options`** — upgrades/features; each has a `prompt_fragment` used by `prompt_builder.py`
- **`dimensions`** — size constraints per product line

House photos and rendered output are stored in the Supabase Storage bucket `renders`.

### Auth

All backend requests require `X-API-Key: dev-key-123` header. The frontend always sends this via the Axios wrapper at `sunroom-app/services/api.ts`. The backend validates it in `auth.py`.

### 3D Renderer (`sunroom-backend/sunroom-3d/`)

Express server wrapping a Puppeteer-driven Three.js scene (`scene.html`). Accepts a JSON config + base64 house photo, returns a JPEG with the sunroom overlaid. Called internally by the Celery task — not exposed to the frontend directly.

> **Do NOT open `scene.html` in the browser preview / run the verification
> workflow on it.** It renders NOTHING standalone — it needs the full render
> payload (camera pose, walls, base64 photo) that only the Celery→renderer
> Puppeteer path supplies, so a preview shows a blank page every time. Editor
> hooks may auto-open the Browser pane or nudge to `preview_start` after a
> `scene.html`/`server.js` edit; ignore them for renderer files. Verify renderer
> changes by generating (or with a Node script like `tests/test_single_wall.js`), not
> the browser. Same for `sunroom-3d/server.js` and `pnp.js`.

### `scene.html` geometry knobs (2026-08-23)

Three named constants at the top of the script own the vertical members. Change
these, not the call sites, and re-verify with a free render (`tools/comp_only.py`):

| Knob | Controls | Value |
| --- | --- | --- |
| `SIDE_FW` | the band you SEE between two units | user-tuned; band = `fw * SIDE_FW * 2` |
| `unitPostW()` | the plain between-unit post | DERIVED from `SIDE_FW` |
| `kingPostW()` | the centre post that runs up the gable | `fw * 1.6` |

**What you see between units is NOT the post.** It is the two neighbouring
panels' own side frames meeting edge to edge: each insets its glass by `sfw`, so
the band is `sfw * 2` and nothing else. The post is drawn inside it and is
invisible unless wider — which is why `unitPostW` is derived rather than free.
Set it independently and `SIDE_FW` silently stops working.

`SIDE_FW` is a taste knob the user re-tunes; do not treat any value in a doc as
current, read the file. If you re-tune it, calibrate against the RENDER, not the
geometry — the operable meeting stile people compare against is drawn proud and
renders ~25% wider than nominal, so "twice the meeting stile" measured 2.02x at
SIDE_FW 0.87 while being 2.9x on paper. Re-tune on the MEAN of several walls.

**Both knobs take the THIN cosmetic width (`fw`, ~2in), never `structFw`.**
Passing the structural width made plain dividers 8in (4in system) to 13.2in (6in),
and broke the king post's whole purpose: `buildWall` passed `structFw` while
`buildGable` passed `fw`, so the "one continuous member" was 2-3x thicker in the
wall than in the gable above it.

#### `readsPixels()` — do NOT hand-enumerate repaint modes

Every realism pass is gated on one predicate at the top of the script, because
the gates used to be hand-written lists (`=== "kontext" || === "photoreal"`) and
when `gpt` was added as a mode nobody went back and added it. The LIVE pipeline
was rendering with THREE passes silently off (found 2026-08-24): photoreal lap
siding on solids, the contact shadow under the structure, and the tone-match to
the photo's light. Add a mode to `PIXEL_MODES`, never to a call site.

Deliberately NOT behind it: `glassMat`'s own per-mode branches (glass tone sets
the glass↔solid value gap) and the door hardware (the small C-shaped pull is the
documented gpt door). Those are tuned per mode; change them with a render.

#### `LAP_SHADE` — lap-siding course strength (taste knob, currently 1.8)

Vinyl/hardieboard course shading. A TASTE KNOB like `SIDE_FW` — read the file,
don't trust a number in a doc. Calibrate against a RENDER: one 8in hardieboard
course maps 64 texels onto ~8 screen pixels on a 22in kneewall in a 512px
composite, so anything under ~15% of the board is sub-pixel and the mip chain
eats it. At the original strength the band measured DEAD FLAT (luma 209-212
across its whole height, no course visible). The fix was three things, not
"darker": a deepened per-board gradient (low frequency, survives every mip
level), a wider lit-lip/shadow pair, and `anisotropy` on the texture — the wall
is seen at a grazing angle, which is what anisotropic filtering is for.

#### Solid kneewall = ONE box per continuous run

A solid kneewall is drawn in `buildWall`, not `buildPanel`: one box spanning
every adjacent unit that has one. Per-unit boxes butted edge to edge look
continuous in the geometry and are not in the raster — two separately rasterized
boxes sharing an edge do not sum to full coverage, and the dark frame stile
behind bled through as a hairline at some seams and not others.

`frameBorder` also takes `y0`: a unit with a solid kneewall starts its side frames
ABOVE the band and skips its bottom rail. Geometry buried inside a lit box is not
hidden — at ~25ft the depth buffer does not resolve 0.03ft, and the stile punched
through the band. **Don't draw what the band covers.**

Runs break at a door, a glass kneewall, or a change of style/height. The trim
board at a door jamb (the end cap) is what stops the AI carrying the band across
a door — wording failed at that twice, geometry fixed it. Keep it.

#### The mirrored-wall trap — costs an afternoon every time

**Wall C is drawn MIRRORED** (`rotation.y = PI` + `scale.x = -1`), so the camera
sees its local **−z** face while wall B shows **+z**. Anything placed on one face
only, or any box whose depth is asymmetric about z=0, appears on one wall and
vanishes on the other. Two real bugs from this in one day:

- lap courses parked just proud of the band's front face → hardieboard showed on
  B, absent on C;
- the band itself was offset to `knFace - 0.16/2`, spanning −0.105..+0.055, so on
  C its own back face buried its own siding lines.

Rule: **centre on the plane, or draw both faces.** `seamMat` is DoubleSide for
exactly this reason. Verify any solid-material change on BOTH walls.

`mirrored` no longer means "is the front wall" (fixed 2026-09-01). In the AB and
BC pairs those were the same thing, and `buildWing` keyed its tall end on it:
`const hiX = mirrored ? wallW : 0`. A 3-wall room breaks the equivalence, because
wall C is a side wall that is also drawn mirrored. Composing its transform
(`rotation.y=PI/2`, `scale.x=-1`, `position.x=wallW_C`), local `(0,y,0)` maps to
world `(wallW_C, y, 0)`, which is the house end, exactly like wall A. Both side
walls run house to front in local +x and only their handedness differs, so C
inherited the front wall's answer and drew its wing tall at the outside and low
at the house, the reverse of wall A on the same roof.

`buildWall` and `buildWing` now take an explicit `houseAtLocalZero`, defaulting
to `!mirrored` so AB and BC are untouched, and wall C passes `true`. Three things
key off it: `hiX`, the shape's `wallH + rise` vertex, and the lap-siding course
clipping. The backing plate's `z` flip is about handedness and stays on
`mirrored`. When you add anything to a mirrored slot, work out which of the two
it depends on: handedness, or which end meets the house.

#### Under-existing: the roofline clip, and what it is allowed to cut (2026-09-02)

The walls are built tall and cut back to the traced roofline in 2D. Two things
that clip is NOT allowed to do, both learned from real renders:

**It must not eat the top rail.** A 3D head member cannot exist — anything at
the top of the fill is above the line and clipped away with it — so
`applyUnderExisting` strokes one in 2D along the line. That stroke was gated on
`UE_FILL`, and `wallsToRoofEdge` turns `UE_FILL` off (the units are built to the
roof edge instead of the header, so the infill panel is gone). The cut is then
DEEPER than it ever was with the fill: the units' own top rail is above the line
along the whole front wall, and on a side wall the line falls away to the header
at the house, taking that wall's top corner with it. Meanwhile the MASK still
stroked its white header, so the mask said "structure" where the composite showed
bare roof. The beam is now drawn wherever the clip runs on a 3-wall capture.

**Its house-side endpoints must be the drawn wall's own top corner, not the
clicked house top.** The traced line mixes two KINDS of point: the roof's OUTER
edge, which the rep clicks (points 7-8), and the house-side tops (points 1-2),
which sit at the HEADER where the ceiling meets the siding. Those agreed while
the walls were built to the header. `wallsToRoofEdge` builds them to the roof
edge — about a foot higher on a real capture — and the endpoints stayed down at
the header, so the clip sliced a wedge off each SIDE wall that widened all the
way in. That is the "top corner of wall C cut off, going diagonal up into the
existing roofline" report. An eave is level, so the roof edge above a house
corner IS the drawn top corner: project it (`worldToScreen`) and use that. Only
the house-side endpoints move; the front segment stays the clicked roof edge,
which is the one the clip exists to trim to.

Measured in `node tests/test_roof_edge_height.js`: on a 1ft header/roof-edge gap
the header click cuts 18.4px mid-wall and 36.4px at the house, while the drawn
top corner cuts 0. The widening is the signature — a uniform trim would read as a
shorter wall; this reads as a corner sliced off.

#### Colour-probe method (free, and it settles arguments)

Tag the geometry you are arguing about with `MeshBasicMaterial({color: 0xff00ff})`,
render through `tools/comp_only.py`, and count pixels. Eyeballing a JPEG and guessing
crop coordinates both failed repeatedly this session; the probe answered in one
render every time (e.g. "does wall C have courses?" → 4px vs 1253px). Always
restore `scene.html` afterwards.

Also: `makeShingleTexture()` uses `Math.random()` once per renderer PROCESS, so
roof noise differs across renderer restarts. Within one process the renderer is
bit-deterministic (verified: 0px between back-to-back renders). Diffing composites
across a restart will show roof edges that are not your change.

### The re-lock mask — the single biggest source of "transparent" renders (2026-09-06)

Step 8 composites the model's output over the ORIGINAL photo through
`prepare_render_mask`, so the customer's house, sky and yard stay pixel-exact.
`composite_bytes_masked` blends PER PIXEL: alpha 0.66 literally means 66% model
output and 34% photograph. **Any drawn pixel below 255 ships see-through.** Two
separate bugs lived in that one function and between them they produced every
"the poles are transparent" report on the patio cover.

**1. The feather ramped INWARD.** The mask was blurred in place, so the ramp sat
on both sides of every edge. On a sunroom wall that is a rounding error; on a
cover it is the whole structure. Measured on session 322b6521:

```
a post is 36px wide and only 9-12px of it were fully opaque
alpha across it: 0.66 0.79 0.88 0.94 0.98 1.00 0.98 0.87 0.66

fully opaque within the drawn structure:
  roof only 48.4%   sunroom studio 92.8%   sunroom under-existing 92.9%
```

Two thirds of every post was alpha-blended with the grass behind it before
anyone saw it. It also capped what the pipeline could ship: the best raw
gpt-image-2 output of the day measured 0.675 of the composite's own contrast and
went out at 0.617. **An opaque cover was not reachable at any prompt or seed.**
The fix dilates by `grow + 3*feather` BEFORE blurring and then takes
`ImageChops.lighter(soft, hard)`. A Gaussian is not compactly supported, so the
dilation alone is not proof — the `lighter` is the guarantee. Three feather radii,
not one, because a Gaussian does not return to 1.0 until ~2.5 sigma inside the
step it is blurring: a bare `grow+feather` held only 28 opaque pixels when grow
said 40.

**2. `grow_px` was 3, and the model misplaces members by ~35px.** Opacity was
only half of it. gpt-image-2 also PLACES members tens of pixels off the
composite, worst at the far end where its perspective drifts:

```
              post 1      post 2      post 3      post 4      post 5
composite     63-99      281-306     543-579     686-711     775-795
mask (grow 3) 52-110     270-318     532-590     674-723     765-805
raw AI        98-135     316-329     531-570     684-713     774-799
shipped       98-118       gone      531-570     684-713     774-799
```

The three NEAR posts landed within 3px; the two far ones went 35px right, fell
outside the mask, and the re-lock replaced them with the photograph — leaving a
part-width sliver that reads exactly like a see-through post. Same displacement
measured on 322b6521 (36px). `grow_px` is now **40**, giving 44 opaque pixels
past the drawn edge.

**The obvious alternative does not work and was measured.** Keeping AI pixels
"wherever the AI differs from the photo" cannot separate a displaced post from
ordinary regeneration: `|AI - photo|` averaged 30 with 21% of pixels over 40
even MORE than 60px from any structure. The model re-renders the whole frame.

What 40px costs: a halo that wide around every member ships the model's edit of
that grass instead of the photograph's, feathered into the photo rather than
cut. The house, sky, neighbours and far yard stay exact, which is what the
re-lock is for. `python tests/test_mask_opacity.py` pins both halves — every
drawn pixel at 255, and an opaque reach clearing the measured 35px drift.

Same bug, smaller, has been here before: grow/feather were 4/14 in the canny era
and were cut to 3/8 on 2026-07-13 over a "faded, semi-transparent overhang" at
the roof rake. Halving it moved the threshold instead of removing it. The refine
path fixed the same class properly by going strictly binary.

#### Every run stores its own composite, mask and RAW model output — use them

`debug-composites/` in the `renders` bucket holds three files per generate, and
they are what made the above measurable without spending a credit:

| file | what |
| --- | --- |
| `<uuid>.jpg` | the composite that went to the model |
| `<uuid>.png` | the renderer's exact structure mask |
| `gptout-<uuid>.png` | the RAW model output, before Step 8 |

Sort the bucket by `created_at` and the three arrive as a timestamp triple
(mask/composite within a second of each other, `gptout` a couple of minutes
later). **Always check the raw output before blaming the model.** Twice now a
"the AI ghosted it" report turned out to be a solid, correct raw output that the
pipeline then took apart.

The useful score is a least-squares projection of `(render - photo)` onto
`(composite - photo)` inside the structure mask — how much of the drawn
structure's own contrast survived. 1.0 = it carries the structure at full
strength, 0.0 = the photo came back. Roof-only runs measured 0.47-0.68 raw, and
the re-lock now costs **exactly zero** on all seven of them.

### Composite colour — read before touching any hex in `scene.html`

Material hexes are **NOT what you see**. Two things stand between an albedo and
the render, both measured 2026-08-22:

1. **Tone-curve compression.** On frame surfaces: albedo `0x00`→(1,1,1),
   `0x80`→(173,171,159), `0xff`→(208,206,194). The whole top half of the range
   collapses into 35 points — pick colours BELOW `0x80` or the change does nothing.
2. **The tone-match pass** matches the structure's brightest decile to the photo's
   brightest decile, which assumes the brightest surface is white. Fine while the
   panel kneewall is white; it would *cancel* any attempt to make a frame colour
   read DARKER than the photo's whites.

Also: "washed out" usually means unsaturated, not too light — reach for warmth
(R−B) before lightness. A mid-grey tan came back from the model repainted
charcoal, because `build_gpt_instruction` said nothing about colour and the model
took it entirely from the pixels. It now states the frame colour (and, only when
the config uses vinyl/hardieboard, names the material and pins its colour to what
the composite already draws).

That siding clause used to say "match the house's siding, unless the house is
brick". A real brick job (2026-08-23) turned the siding brick-coloured AND bled
that colour onto the gable and transom glass. Asking this model to perceive the
house's material, judge it, and conditionally recolour ONE region is the failure
mode: it cannot segment the region reliably, and perception+condition+negation is
the shape its adherence degrades on. State known values (like the frame colour);
never ask it to derive one from the photo. To genuinely match the house, add a
siding COLOUR to the configurator and draw it into the composite; until then the
rep's follow-up edit on the editor is the right tool.
Check: `python tests/test_gpt_prompt.py`.

So: pick the RENDERED colour you want, read the albedo back off the curve, then
verify with a real render — `python tools/comp_only.py <session_id> out.jpg`, free, no
AI credits. Do not eyeball the hex; that is what the failed "tan ladder" in
HANDOFF was.

One trick that makes this cheap: tagging a material `0xff00ff` then rendering
gives a pixel-exact mask for whatever surface you want to measure — colour-code
two suspects at once to find which element is actually drawing an artifact.

> **Harness trap (2):** send the LIVE `FLUX_REPAINT_MODE` as `repaintMode`, the way
> `_render_payload` does. `scene.html` is mode-aware — under `kontext` a sliding
> door gets a bold leaf frame and a long bar pull, under the live `gpt` it gets a
> small C-shaped pull — so a harness pinned to the wrong mode shows door hardware
> and glass the app never draws. `tools/comp_only.py` was pinned to `kontext`; fixed.
>
> **Harness trap:** the frontend stamps the structure-wide solid styles
> (`kneewallSolidStyle`, `transomSolidStyle`, gable `solidStyle`) onto every unit
> as it builds `wallDataForBackend` (`useConfigureState` ~L1855). A script reading
> `draft_state` RAW skips that, the renderer falls back to `"panel"`, and you
> verify a plain white skirt for a config that is actually hardieboard.
> `tools/comp_only.py` stamps them; copy that if you write a new harness. Same class as
> the `mountHeight`-in-inches trap.

### AI models

#### THE PROMPT MAY ONLY DESCRIBE WHAT IS IN THE COMPOSITE (2026-09-03)

The single highest-value rule in this file. The door clause is the acute case
because it is the highest-emphasis sentence in the whole instruction — "Pay very
close attention to the door ... exactly as drawn in the composite" — so naming a
door with no pixels is not a *risk* of a hallucination, it is an instruction to
produce one. The model is told to look closely at something that is not there,
and the only way to comply is to invent it.

**Visibility.** `_door_styles` used to scan every wall in the config, including
ones drawn facing AWAY from the camera. Session `eaf356c5`: a 3-wall room, six
units, the only door on wall C; the camera solves to x=-6.37 with wall C at
x=12.00, so C faces away and is occluded by A and B. **Eight generations in a
row painted a door onto a wall that has none**, while every earlier job — door on
a visible wall — was fine. Eight for eight out of a stochastic model is the tell:
it was not guessing, it was obeying.

The renderer is the one thing that knows what it drew, so it says so.
`visibleWalls()` (server.js) tests each wall's outward normal against the solved
camera and returns the ids alongside `combo` — the same contract, for the same
reason. The footprint is a rectangle, so a back-facing side wall is always fully
hidden behind the other two and a plain normal test is exact; no occlusion pass.
`_door_styles(wall_data, visible_walls)` skips the rest. `None` means an older
renderer or a harness and FAILS OPEN — describing a door that IS on screen still
beats describing none. On that session the instruction went from 888 chars
asserting a door with no pixels to 524 with the word "door" nowhere in it.

**Position.** Even in frame, "a door exists" does not place it. Session
`2e71aae7`: front wall 23ft in four equal 69in bays, door in bay 1, camera off
the far RIGHT end at x=36.3. Projected into a 1280px composite those bays measure
**59, 78, 108 and 159px** — the door is the farthest and smallest thing in the
frame at 4.6% of the image width, and the model kept drawing it mid-wall where
the units are big. `doorSpots()` projects each visible door's centre through the
exact render camera and returns its position across the picture (0 = the
structure's leftmost drawn edge, 1 = its rightmost, measured over VISIBLE walls
only so a hidden wall cannot stretch the frame). `_door_position_phrase` turns
that into one short sentence — "It is at the far left end of the sunroom." —
buckets rather than a percentage, because "at 4% from the left" is a number to
reason about and "at the far left end" is a place to look.

It does NOT name the wall, and should not. From outside a rectangular footprint
you see at most two walls, they meet at one corner and neither doubles back in
image-x, so the visible walls PARTITION the picture and a position implies its
wall. Measured on that camera: wall B spans t 0.041..0.467 and wall C spans
0.724..0.921, no overlap. Naming the wall would hand the model a noun it has to
map onto the image itself, and every time this project has done that it drew one.

**"wide" is out of the sliding phrases.** Every bay on that wall was the same
69in, so the word carried nothing from the config — and read against the picture
it points at the biggest bay, which is the near one, which is exactly where the
wrong renders put the door. Pinned in `tests/test_gpt_prompt.py`.

**A guard that asks the model to check does not work.** On 2026-09-02 the door
clause was hand-edited to "(which is ONLY UNITS where the glass pane goes all the
way to the ground, no kneewall. If you don't see something like this, DO NOT
RENDER A DOOR)". It could never help, for three separate reasons and each one is
a rule this file already had:

1. It only exists when `doors` is non-empty — i.e. only when the config HAS a
   door — so it could never suppress the case it was written for.
2. Negation. It puts the words "render a door" in the most-attended sentence of
   a short instruction. Adding "not a hinged entry door" once DOUBLED that noun
   and the model painted hinged doors (2026-07-12).
3. Perception + condition. "If you don't see something like this" is the exact
   shape the siding clause failed on and was deleted for.

It also cost 146 chars, 16% of the whole instruction, in a pipeline where the
long variant measurably LOST a head-to-head. The fault was upstream and belonged
upstream. **Do not re-add it.**

**A config where the door is not the odd one out is hard even when visible.**
`eaf356c5` had six units, five of them operable sliders. An `oper` draws a
meeting stile at mid-width plus a proud sash frame, so "two glass panels split by
a central stile" describes all six; the door's only differentiators are a 16in
kneewall gap (19% of an 84in wall), a `fw*1.7` stile against the oper's `fw*0.4`,
and a small C-pull. scene.html already warns about this at the door-handle
comment: geometrically an all-glass slider is two panes and a mullion, i.e.
identical to two fixed windows. If wording and position are not enough, the next
move is a THRESHOLD PLATE at the door's floor line — every other unit has a
kneewall band in that space, so a threshold is a cue no window can have.

Checks: `node tests/test_visible_walls.js` (visibility, module scope, door
positions, the wall partition, and the response pass-through) and
`python tests/test_gpt_prompt.py`.


- **The gpt instruction is SHORT, and grows only by CONDITIONAL clauses.**
  `build_gpt_instruction()` states KNOWN VALUES from the config; it never asks
  the model to perceive or judge. That distinction is the whole lesson: naming
  the frame colour worked, the old siding clause ("match the house, unless
  brick") failed and was deleted, because perception + condition + negation is
  the shape this model's adherence degrades on.
  - **kneewall clause** (2026-08-25, gated on the config having one) — worked.
  - **door clause** (2026-08-25, gated on the config having one) — names the
    style from `GPT_DOOR_PHRASES`.
  - **`GPT_DOOR_PHRASES` vs `DOOR_STYLE_EMPHASIS`: two tables on purpose.**
    scene.html draws different door hardware per mode, so the words must match
    the pixels the model is actually looking at. Under `gpt` a sliding door gets
    a bold central stile and a small dark C-SHAPED pull; the leaf frame, kick
    rail, threshold and long vertical bar pull are all kontext-only.
    `DOOR_STYLE_EMPHASIS` still describes the kontext composite and is correct
    there. Both are AFFIRMATIVE-ONLY — including "not a hinged entry door" once
    DOUBLED that noun and the model painted hinged doors (2026-07-12).
  - **A door WITH a transom is its OWN phrase, keyed `<style>_t`** (2026-08-26).
    `GPT_DOOR_PHRASES["sliding"]` says "two FULL-HEIGHT glass panels", which is
    affirmatively wrong over a transom — the door's glass stops at its head rail
    — and it arrives under "Pay very close attention to the door", the highest
    -emphasis sentence in the instruction. `_door_styles` used to collapse
    `door` and `door_t` onto the same style key, so on a real tan job the model
    did exactly as told, ran the glass to the top, and DELETED a transom the
    composite had drawn correctly. Only screen doors kept their panel type as
    the key, which is why `screen_door_t` was the one entry in that table that
    mentioned a transom at all.
    The fix is a separate phrase, not the old phrase plus a correction: leaving
    "full-height" in and appending "…but there is a transom" is perception +
    negation, the shape this model degrades on. `_door_styles` falls back to the
    plain style key where no `_t` variant exists, so french/entry/storm keep
    today's wording — their phrases make no claim about panel height, so there
    is nothing for a transom to contradict. `tests/test_gpt_prompt.py` pins that
    `door_t` never emits "full-height" and that plain `door` still does.
  - **Transoms on NON-door units still have no textual anchor**, and their only
    visual one is the divider rail — `fw * 1.3` ≈ 2.6in against the `fw *
    SIDE_FW * 2` ≈ 8in vertical bands beside them, and a glass transom over
    glass is the SAME `glassMat` above and below that rail. That rail's width
    was tuned for Canny, where edge contrast was the whole signal; nobody
    re-checked it after the switch to a model that reads pixels. Unmeasured —
    score it with `tools/comp_only.py` before widening the rail or adding a clause.
  - entry/storm doors have NO door-specific geometry in the composite, so for
    those the text is the only thing carrying the door.
  - `tests/test_gpt_prompt.py` caps the length and pins all of the above. Three bumps
    on 2026-08-25 (480 → 620 → 780). A fourth should trigger re-running the
    short-vs-long A/B, not another bump: the 1900-char Kontext instruction
    measurably LOST that comparison.
- **A 3-wall room needs the `"ABC"` position table** (fixed 2026-09-01).
  `WALL_POSITION_BY_COMBO` had exactly two entries, AB and BC, so a 3-wall room,
  which has all three ids, fell into BC. The prompt came out with wall A dropped
  entirely, B called the left side wall and C called the front wall, both wrong,
  plus a gable sentence saying the ridge ran across the view while `scene.html`
  drew the gable pointing at the camera (`gableOnFront = cSpec.wall_id === "B"`,
  which is true for ABC). The prompt stated the opposite of the pixels.
  - `"ABC"` is only ever explicit, never inferred. The wall set cannot tell a
    3-wall capture from a 3-wall room photographed as a 2-wall L, since both have
    A, B and C but the L renders one pair, so guessing would describe three walls
    over a two-wall composite. The renderer knows which it drew and reports it,
    and `tasks.py`'s combo reconciliation now accepts `"ABC"`. That is what makes
    this robust while the frontend still sends a 2-wall combo for a 3-wall room.
  - ABC follows the AB branch for gable orientation, because for a 3-wall room
    `cSpec` is wall B, so the gable end faces the camera.
  - `python tests/test_prompt_builder.py` pins it. It was mutation-tested:
    reverting `_resolve_combo` makes it fail and print the broken prompt.
- **Roof only gets its own noun and one affirmative clause.** See the roof-only
  section below. It is the one style whose subject is not an enclosed room, so it
  is the one where the model's prior works against the composite. Not measured
  yet, so A/B it with `tools/comp_only.py` before trusting it.
- **ACTIVE MODEL (2026-08-20): `openai/gpt-image-2`** via `FLUX_REPAINT_MODE=gpt`
  → `run_gpt_image()` (`replicate_service.py`) + `build_gpt_instruction()`
  (`prompt_builder.py`). Replaced the whole FLUX Kontext family after a measured
  head-to-head — see `docs/HANDOFF.md` session 8. Everything below about kontext
  is the PREVIOUS architecture, kept as a fallback path.
- **Follow-up edits (`/generate/refine`)**: the salesperson types a change in
  plain words on the editor ("make the kneewall match the house") and the CURRENT
  RENDER is fed back to the model, so only what was asked moves. gpt-image redraws
  the WHOLE frame per call, so `restore_unchanged()` puts every pixel the edit did
  not touch back from the previous render — without it a chain of edits visibly
  softens the parts nobody asked about (that was the "ghosting"; it is the model's
  generation loss, not compression).
  **Its mask is STRICTLY BINARY and must stay that way (2026-08-23).** Every output
  pixel comes wholly from the new render or wholly from the previous one. The earlier
  feathered mask left 6.6-14.3% of every real frame at partial alpha (measured over 12
  refine steps across 4 sessions), and averaging two independent generations of the
  same scene IS the doubled, see-through structure it was meant to prevent — the
  anti-ghosting code was causing the ghosting. It now also bails out (shipping the
  model's output untouched) on an aspect change, a global offset detected by phase
  correlation, no coherent changed region, or >60% coverage: one clean generation
  always beats a blend of two. A binary mask also makes CHAINING lossless, since
  pixels outside an edit come back bit-identical.
  **Scope:** refine is for what the CONFIG cannot express — lighting, surroundings,
  clutter. For materials, colours, doors or layout, change the config and re-generate
  (the editor's Tweak button): the composite is deterministic and the render stays
  exactly one generation deep, for the same one model call.
  **Refines must keep the RENDER's resolution.** `composite_bytes_masked` takes a
  `reference` argument: the default ("base") scales the top image down to the
  base, which is right for the canny path (the photo is the truth being
  protected) and was silently halving every refined render — the re-lock passes
  the refined render as `top` and the RESIZED HOUSE PHOTO as `base`. Measured on
  session 530bae44: render 1 was 1024x768 (FINAL_UPSCALE), every refine after it
  512x384, and the chain visibly softened — reported as "faint overlaps between
  consecutive generations". The refine now passes `reference="top"`. Note
  restore_unchanged was NOT at fault: renders 2 and 3 were 83.5% bit-identical,
  exactly as a binary mask should give. Note also FINAL_UPSCALE runs on generate
  but not on refine, so a refined render is still native, not 2K.
  Check: `python tests/test_restore_unchanged.py`. Async (Celery
  `refine_render_task` + polling) because the edit takes ~128s and a held-open
  request that long is lost to a phone locking. Results APPEND to `render_urls`;
  every version stays in the gallery. Optional migration:
  `ALTER TABLE configurations ADD COLUMN refine_status text, ADD COLUMN refine_error text;`
  — works without it (completion is detected by the render list growing), but
  failures can't be reported.
- **Active model (2026-07-13): `black-forest-labs/flux-kontext-pro`**, image
  EDITING selected by `FLUX_REPAINT_MODE=kontext`. The 3D composite goes in as
  an actual image; `run_flux_kontext()` (`replicate_service.py`) sends a SHORT
  instruction (`build_kontext_instruction()`, `prompt_builder.py`) because the
  config lives in the composite's pixels, not the text — don't paste the long
  wall-description prompt into it, instruction adherence degrades. `scene.html`
  is mode-aware via `payload.repaintMode` → module var `GLASS_STYLE`: kontext
  gets photoreal reflective glass + white handles; canny fallback keeps the old
  low-reflection glass + dark unlit handles (edge contrast, not realism).
- **Fallback: `flux-canny-dev`** (edge/ControlNet), `FLUX_REPAINT_MODE=controlnet`.
  Canny edges lock geometry but NOT material identity — every seed re-guesses
  glass/solid/transom from global text, which is why canny hit a config-drift
  ceiling no amount of prompt tuning could close.
- **`flux-fill` inpaint**: disregards the composite entirely — never use for
  config fidelity.
> **DROPPED (2026-09-01): model fine-tuning of any kind.** A paired-LoRA plan
> once called for collecting ~50 photographs of real customers' finished jobs as
> training pairs. It is not being pursued and no training data is kept. The
> product does not need it: `gpt-image-2` holds the drawn layout without it, and
> a dataset of customers' homes is a liability nothing here was ever going to
> repay. Do not reintroduce a training corpus built from customer photos.
- **Render consistency** (all variations usable): under canny the levers were
  guidance/scale, prompt/composite clarity, and the over-generate+filter
  (`app/judge.py`, now fixed — see `.env` note). Under the live `gpt` mode the
  composite's own realism (glass tone, geometry) matters more than any prompt
  tuning. Sweep canny params with
  `sunroom-backend/tools/tune_consistency.py`; A/B kontext with
  `sunroom-backend/tools/ab_kontext.py`. Full notes in `docs/TODO.md`.

### Screen rooms (`2_inch`)

**A door does not consume the ≤48in panel rule — it changes the unit COUNT**
(user rule, 2026-08-31). A screen door is a fixed 36in leaf, so only what is
LEFT of the wall gets divided into panels. Counting units as `ceil(width / 48)`
before knowing about doors made a 96in wall with one door come out `[36, 60]`:
two units, one a foot over the maximum. It must be `[36, 30, 30]`.
`unitCountFor()` + `relayoutScreenUnits()` in `useConfigureState.ts` are THE one
implementation, used both when the width changes and when a unit is toggled into
a door, because those two disagreeing about the same wall is exactly the drift
this replaced. **A door keeps its position along the WALL, not its index**: the
first version appended the new panel at the end, so a door on the right of a
two-unit wall became the middle of three. Each door's index is rescaled to the
new unit count, so an edge door stays on its edge. Hand-locked widths still win: restructuring only happens in
auto-divide mode. `node tests/units.test.mjs` sweeps 40-400in against 0/1/2
doors and asserts doors are exactly 36, no panel exceeds 48, and the widths sum
to the wall.

Full path through the same pipeline: `useConfigureState` maps `screenRoom` state →
`wallData` (screen panel types + `screenOptions` for kneewall/chairrail/handrail),
`scene.html` draws screen mesh / doors / rails, `prompt_builder.py` describes screen
(not glass). Composite screen is a dark unlit `screenMat`. See `docs/TODO.md` for rough edges.

### Roof only: an attached patio cover (2026-09-01, built out 2026-09-04)

A ledger on the house, posts along the front, a roof, and nothing else.
Before this it had a configurator and a price but no picture. The renderer had no
`roof_only` branch at all, so with `walls: []` every slot resolved to undefined
and the roof was drawn at a hardcoded 18x10ft fallback.

It reuses the 3-wall capture and solver unchanged. An attached cover projects
from a flat run of house wall, which is the same rectangle a 3-wall room has, so
it is captured with the same six points under the same `_6pt` key. That key is
what routes the backend to `solveCameraThreeWallAutoFit`. The camera pins
`wallCount` to 3 and hides the selector. There is no new PnP code for this style,
and it inherits the auto-fit fix above.

server.js synthesizes the A/B/C wall specs from the roof-only dimensions rather
than teaching the renderer a second geometry path. The footprint, the 3-wall
dimensions, the auto-fit rescale and scene.html's `bSpec`/`cSpec`/`dSpec` slots
then all work unchanged. The specs carry no units so nothing draws them, and a
`roofOnly` flag routes the drawing to `buildCover`.

| Trap | Why |
| --- | --- |
| The synthesized height is the LEDGER, not the posts | It is the vertical reference the solve puts the clicked house-side points at, and what the rep clicks there is where the roof meets the house, the high end of the slope. Handing it the post height told the solver a 7ft ledger was 6ft. It fitted the ledger anyway, the scene read that as the eave, and the posts came out ledger-tall with the roof overshooting on top: every vertical about 17% oversized. The post height travels separately as `roofOnlyPostFt`, and the scene sets `wallH = fittedLedger - ROOF_RISE`. |
| `"roof_only"` is a product, not a shape | `buildRoof` only understands gable and studio. `roofOnlyRoof` carries the sub-style, and everything that branches on `roofStyle` has to see a shape. |
| The interior occluder must be skipped | It exists so see-through glass reveals a dark room instead of the real house. A cover has no glass, and the house, patio and yard are supposed to show through. Drawing it filled the space between the posts with a solid slab that reads as a wall. **The consequence is the ceiling below.** |
| The footprint travels on its own | `walls` is empty, so unlike every other style it cannot be read back out of `wall_data`. `roofOnlyWidthIn`, `roofOnlyDepthIn`, `roofOnlyWallHeightIn` and `roofOnlyOpts` go through `buildGenerateParams`, `GenerateRequest` and `_render_payload`. They are also in `RENDER_KEY_FIELDS`, or editing a dimension does not invalidate the render. |
| No product line | The product line is the wall system, and a cover has no walls. Step 1 hides the picker and `generateBlockers` stops requiring it. The two `selectedProductLine.wall_system` dereferences are optional-chained rather than reordered, because hoisting the roof-only branch above the screen-room branch is what broke this function once before. See the header of `tests/blockers.test.mjs`. |

Blockers require all four dimensions and the shape. They are the geometry for
this style, and blank ones used to render that 18x10ft box at a guessed height,
which looks like a real answer.

#### `buildCover()` — everything under the roof (2026-09-04)

`buildRoof` draws the roof surface; `buildCover` owns everything you see UNDER
it, which is most of what the customer looks at because there are no walls in
the way. The world frame is the one every other style uses (house at z=0, front
at z=wallW_B, x runs 0..wallW_C, `wallH` is the FRONT eave), so:

- **studio** high at the house, falling to `wallH` at the front — `buildRoof`'s
  `alongX = false` branch, which is the one roof-only always gets because
  `gableOnFront` is true for ABC.
- **gable** ridge along Z at `x = wallW_C/2`, peak `wallH + rise`, both slopes
  falling to `wallH` at x=0 and x=wallW_C.

Get either backwards and the ceiling floats through the roof.

| Piece | Note |
| --- | --- |
| **Ceiling** | The largest bright surface in a real cover and previously a HOLE — the occluder is skipped, so renders showed grass through the roof. One panel for a studio, two meeting at the ridge for a gable, hung 0.06ft under the roof plane. Colour follows the ROOF (the catalog sells White and Tan roofs), read from the roof option's NAME since the renderer never sees the catalog. |
| **Posts** | Count arrives already resolved from `roofOnlyPostCountFor` — the renderer never re-derives it, so the number in the picture is the number the quote was built against. Evenly spaced, corners included. |
| **Beam** | Deepened from `postW * 0.6` (~3in) to 0.7ft. It is the horizontal line the eye follows across the front, and on a gable it IS the member across the gable end. |
| **King post** | Front beam up to the peak, gable only. |
| **Fascia** | 0.55ft band along the eave, plus rake boards down both gable slopes. See the warning below. |
| **Solid wing / gable** | Set `postW * 0.7` BEHIND the beam so the posts still read in front of it (user: the posts stay visible). `panel` uses `kneewallHex`; vinyl and hardieboard use `kneewallMat` so they get the real lap texture. |
| **Gutter + downspouts** | Only when `Gutter and Downspout` is on the quote. Two side gutters on a gable ("gables have two"), one across the front on a studio, downspouts on the outer posts. |

> **The fascia is the one to score first.** `buildRoof`'s studio branch
> deliberately draws NO front fascia — that board was the "tan line outlining the
> roof" over three rounds (2026-07-21). That finding was on a WALLED room, where
> the board sits directly above the wall tops and the warm rig washed it to a
> strip a different colour from the frames right beneath it. On a cover its
> neighbours are sky above and a white ceiling below, so the comparison that made
> it read wrong is not there. If it comes back as a stripe, the fix is
> `buildCover`'s band and not `buildRoof`'s.

**Post count** (`roofOnlyPostCountFor`, user 2026-09-04; superseded twice, see
"Two post counts" below): `ceil(widthFt / 8) + 1`,
floored at 2. A beam spans up to 8ft and N posts make N-1 bays, so 8ft is 2 posts
and one 8ft bay, 8.1ft is 3, 16ft is 3, 24ft is 4. A GABLE is forced ODD and
floored at 3, because its middle post carries the peak and an even count puts a
gap exactly there — that is what reconciles the span rule with "a gable always
has three posts": three is its minimum, not its maximum. A 20ft gable comes out
at 5. The rep's own number overrides either, under the same floors and the same
odd rule. Mirrored in `_draft_post_count` (tasks.py) for the draft preview only;
change one, change both, and `node tests/roof_only.test.mjs` catches you.

**Roof pricing** (`roofOnlyBilled`, user 2026-09-04):
`(post width + 2) x (post projection + 1)`, ceiled to feet BEFORE the overhang is
added. The same allowance a walled room's roof already carries, because it is
the same roof — the panels run past the posts and that material is real. ONE
exported helper with four callers (step 6's live subtotal, `calculateTotal`,
`buildPriceBreakdown`, and step 1's own box), because three of those already
drifted once on the walled path, which is why `getRoofCost` exists at all.
Zero until both dimensions are entered, so a half-filled form cannot bill the
bare 2 x 1 overhang.

Step 1 shows the billed area, the two dimension pairs and the price together.
The rep has to answer "why is it 286 sq ft when I measured 20 x 12" in front of
the customer, and the quote line carries both numbers for the same reason:
`20 x 12 ft posts -> billed 22 x 13 ft (286 sq ft) at $165/sq ft`. Saying only
"22 x 13" over a cover the customer measured reads as a mistake.

**Solid wings and gables** are priced off the SAME `Solid Wing Panel (per wall)`
option and the same counts as a walled room (`gableLineFor`): 2 for a gable, 1
per wing, derived at pricing time by `roofOnlySolidPanels` and never stored —
the lesson from the 14 saved drafts a stored gable count undercharged by $42,920.
`sidingSqFt` gained a roof-only branch so vinyl and hardieboard also bill
`Bead Board, Soffit or Vinyl Siding` at the same 2/3-of-the-bounding-box rule.
A wing is STUDIO-only and a solid gable GABLE-only, so a toggle left over from
the other sub-style can never bill for a panel that is not drawn.

**The inputs are POST PROJECTION then POST WIDTH** (user, 2026-09-04) — the
order the rep measures in, and the words they use: the projection is how far it
comes off the house, the width is the run along it. The blocker messages say the
same thing.

#### What moved in `buildCover` on 2026-09-06 (all user-driven)

A day of "that looks wrong" on real renders. Each of these is small, and each
one was verified against a render, not reasoned about:

| Change | Why |
| --- | --- |
| **Studio rake boards** down both side edges | A gable got side eaves and rake boards; a studio got one board along the front eave only, so its two house-to-front edges ended as a bare cut through the roof slab. The right-hand one lands edge-on against the siding and reads as the roof being sliced off. It was NOT a mask: the composite, the structure mask and the raw model output all stopped at x≈795 together. |
| ...but **NOT on a side that has a wing** | The wing already terminates that edge, and the board sits ~0.45ft outboard of it while hanging below the roof plane, so from any viewpoint off to that side it projects across the top of the wing and slices it. `test_cover_siding.js` catches it — the lap-course probe reads the board instead of the panel and the within-a-height variance more than doubles. |
| **Wing flush with the outer face**, `wallW_C + postW/2` | It was inset `postW * 0.7`, which is the solid GABLE's rule (the panel has to sit behind the beam and king post). A studio side wing has nothing to sit behind — it occupies the band from the beam up to the roof and the posts stop AT the beam, so the two never overlap vertically. The inset opened 0.74ft of soffit between the panel and the roof edge. |
| **Wing runs past the house plane**, `z = -postW*0.8` | Its house-side edge ended at z=0, and near the house the camera looks along the panel at a shallow enough angle to see past that edge onto the siding — which reads as the wing stopping short. The top edge still lands on the roof plane within ~0.07ft at z=0, so it cannot poke above the roofline (`buildRoof` uses z0=0, no rear tuck). |
| **Gable posts run the PROJECTION** | A gable's eaves are the two side runs, house to front, so that is where its posts stand — not across the gable end. Same `ceil(run/8)+1` rule applied to the projection, on both sides, corners included at BOTH ends, PLUS a centre post at the gable end under the peak. So a gable draws 2n+1 and always fronts on three. |
| **Gable ledger drops to the EAVE** | It is drawn at the high end of the slope, which is right for a studio. A gable has no high end at the house, so the ledger was floating at peak height as a bare white bar clear of the structure. |
| **Gable rise grows UP from the clicked line** | `wallH` arriving at the roofOnly block is the fitted height of the line the rep CLICKED. For a studio that line is the LEDGER, so the eave drops one rise below it. For a gable the eave is level all round and what meets the house at those points IS the eave — so leave `wallH` alone and let the peak grow up. Subtracting there dropped the whole frame a rise below the clicks and put only the ridge back on them. `test_cover_edges.js` pins the direction. |
| **Solid gable at the FRONT face**, and no king post | Reverses the 2026-09-02 "the king post and the cross beam stay drawn in front of it": the post ran floor-to-peak down the middle and split the solid material in two. The panel now sits on the outer face — but that put its front face on exactly the post's front plane, and coplanar surfaces z-fight, which showed as faint vertical streaks of the post through the panel. The post is skipped entirely when the gable is filled. Same rule as the solid kneewall's buried stiles: don't draw what the panel covers. |

**Two post counts, and a gable's total is always odd** (user, 2026-10-11).
`roofOnlyPostLayout(widthIn, depthIn, subStyle, frontOv, sideOv)` returns
`{front, side, total}`:

| | front (the B wall, corners included) | side (each of A and C, front corner NOT counted) |
| --- | --- | --- |
| studio | `ceil(widthFt / 8) + 1`, at least 2 | none |
| gable | 3, ODD always, at least 3: the middle post carries the peak and the rest pair up either side of it. The gable-end beam carries no rafters, so the span rule is not its | `ceil(projectionFt / 8)`, at least 1, the last one at the house |

`total = front + 2 x side` is the pier footing count, and on a gable it is odd
whatever the rep enters, because the front rounds UP to odd and the sides come in
pairs. The defaults reproduce the single count they replaced exactly (`2n + 1`),
so no saved quote changes price by being reopened. The rep sets each count with a
`Stepper` (a gable's front steps in twos) beside a plan that draws every post.

State is `roofOnlyFrontPosts` / `roofOnlySidePosts` ("" = auto). A draft saved
with the old single `roofOnlyPostCount` is mapped at hydrate
(`legacyPostOverrides`): the front on a studio; on a gable it meant positions down
each side INCLUDING both corners, so `side = n - 1`.

The payload keeps `postCount` in the meaning the renderer has always read (a
studio's front; a gable's positions down each side, both corners included, which
is `side + 1`) and adds `frontPosts`. A renderer that predates it draws three
across the gable end and everything else right. Mirrored in `_draft_post_count`
(tasks.py, `tests/test_roof_only_posts.py`) and `tests/roof_only.test.mjs`;
`test_cover_posts.js` pins the drawn row.

#### `roofOnlyOpts` — one JSON field, not seven

Post count, solid style, wing/gable flags, ceiling colour and the gutter flag
travel as ONE json string, the way `wallData` already does. Seven flat fields
would each need adding to `buildGenerateParams`, generate.tsx, preview.tsx,
`GenerateRequest`, `_render_payload`, server.js and `RENDER_KEY_FIELDS` — forty
edit sites instead of six, and one render-key entry instead of seven.
`_parse_roof_only_opts` (tasks.py) validates and defaults every key, so a
malformed blob draws the old two-post cover rather than 500ing a render someone
is waiting on.

#### The prompt clause

Not measured yet. `build_gpt_instruction` swaps the noun to "open patio cover"
and drops the shared opening's "wall design" and "panel layout", which are
phantom nouns on a structure that has neither.

A solid wing or gable makes "open on every side" affirmatively WRONG, and that
sentence sits high in a short instruction — so a filled cover gets a DIFFERENT
sentence, never the open one plus a correction. "Open on every side, except the
left" is perception + condition + negation, the shape this model degrades on,
and the same failure that deleted a transom when `sliding` promised "full-height
glass panels" over one. Written as one LIST rather than a clause per panel:
per-panel clauses put the both-wings prompt at 730 chars, over the 700 cap, and
AGENTS.md is explicit that a fourth length bump should trigger re-running the
short-vs-long A/B instead. Worst case (all three filled) is now 667.

Score it before trusting it: `python tools/comp_only.py <sid> out.jpg` is free,
so A/B the clause in and out on the same composite. If the model still walls the
cover in, the next move is the composite rather than a longer sentence, because
geometry has beaten wording every time in this codebase.
`python tests/test_gpt_prompt.py` pins the clauses, and pins that the walled
prompt is byte-identical.

**An OPEN gable end gets its own clause, and it is the one place here where
wording is the only lever** (2026-09-06):

> The gable end is an open triangle: inside it is the white underside of the
> roof, running back to the house.

The composite cannot express the difference. The gable triangle is filled by the
white ceiling behind it, framed by the cross beam, the rake boards and the
centre post — pixel-for-pixel what a solid gable panel with trim looks like — so
the model painted a solid panel on a config with `gableSolid` false. **Geometry
was tried first and failed:** shading the ceiling from luma 228 to 168, well
clear of the frames at 210, produced the same solid panel a shade darker. It was
reverted, because a real cover's ceiling is white and the value gap turned out
not to be the cue. Do not re-darken the ceiling.

The sentence names the SURFACE, never the absence — "not filled in" would put
`filled in` in the highest-attention position, the shape that painted hinged
doors over sliding ones and deleted a transom. "running back to the house" is
the depth cue in words, since a flat panel does not recede. It says nothing
about what shows THROUGH the cover, which is what produced two see-through
renders on 2026-09-05 and is still forbidden by the test. **Unmeasured.**

**A gutter clause was written and REVERTED the same day, and the reason is the
length ceiling.** A detailed one (profile, colour, where it runs, where it drops)
took the roof-only prompt to 774 chars and the render came back transparent and
blurry — the same direction as the original short-vs-long A/B. 586 renders fine.
That is now three data points on length in this pipeline. `scene.html` still
draws a gutter band and two downspouts when the option is on; the prompt says
nothing about them.

### Docs

`README.md` (the repo's public face — what the product is, how to run it),
`docs/HANDOFF.md` (AB-wall render saga), `docs/TODO.md` (running work + consistency +
screen-room follow-ups), `docs/DEPLOYMENT.md` (auth/multi-user/deploy checklist — last steps).

**Start at the top of `docs/TODO.md`** — the open kneewall-height item carries the
measured baseline, the four hypotheses already ruled out (with evidence), and the
tooling to score any new attempt. Do not re-run those experiments.

### Gotcha: the quote screen and its PDF drift, and inline styles are how

The PDF in `quote.tsx` is hand-synced with the on-screen quote (its stylesheet
says so). On 2026-08-31 the Details column printed grey while the screen showed
it black: the stylesheet rule `tbody td { color: #1b232e }` was correct, but the
cell was emitted with `style="color:#8a8880"` and an inline style always wins.
When the two disagree, check for an inline override on the element before
touching the stylesheet.

### Gotcha: `Hairline` and `Shadow` are OBJECTS, and a bad style value breaks a whole StyleSheet

`constants/Theme.ts` exports `Hairline = {thin, base, thick}` and
`Shadow = {ambient, lift, modal}` — not a number and not a single style. Writing
`borderWidth: Hairline` or `...Shadow.lg` type-checks *nowhere useful*: the entry
becomes an invalid `ViewStyle`, `StyleSheet.create` falls back to its untyped
overload, and **every key in that sheet comes back as
`ViewStyle | TextStyle | ImageStyle`**. The error then lands on a completely
different line — a conditional `style={({pressed}) => [styles.a, cond && styles.b]}`
array that was fine — with a message about `RecursiveArray` that says nothing
about the real cause.

Two rules that follow:

- Read the **tail** of `tsc` output, not the head. The genuine error
  (`Property 'lg' does not exist on type ...`) was the LAST line while the
  cascade filled the first twenty. Chasing the first error cost two wrong
  theories (the `...Shadow` spread, then mixing Text and View styles in one
  sheet — neither was it; FlowNav does both and compiles).
- `Space`, `Radius`, `Hairline`, `Shadow` and `FontSize` are all fixed scales.
  `FontSize` has no `footnote` or `headline`; the ladder is micro / tiny /
  caption / small / body / callout / label / subhead / heading / title.

### Gotcha: the root `.gitignore` was ignoring ITSELF (fixed 2026-09-04)

Line 15 of the root `.gitignore` was `.gitignore`, so the file was never
committed and existed only on one machine. Every rule in it was unenforced on
anyone else's clone — which is the whole mechanism behind "why does that file
show up for him and not for me". Most rules were harmless duplicates (`venv/`,
`node_modules/`, `*.pyc`, `.env` all repeat in the three tracked sub-gitignores),
but `.Codex/`, `.impeccable/` and the doc files existed nowhere else.

Second half of the same report: `npm install` run from `/sunroom` or
`/sunroom-backend` walks up, finds no `package.json` (neither directory has one —
the only node projects are `sunroom-app/` and `sunroom-backend/sunroom-3d/`), and
drops a fresh `package-lock.json` and `node_modules/` right there. Nothing
ignored them, so they looked like real new files, got committed, and conflicted
on the next pull. Both paths are now ignored explicitly; the two REAL lock files
stay tracked and are in sync with their `package.json`.

If a real lock file ever churns instead, the cause is npm versions differing
between machines (a different major writes a different `lockfileVersion` and
rewrites the whole file). The fix is `npm ci`, not `npm install`, for anyone who
is not deliberately changing dependencies.

### Which vendor bills what (checked against the live API, 2026-09-03)

Every model call goes to `api.replicate.com` — there is no `openai` import and no
call to `api.openai.com` anywhere in this repo. The split people notice is caused
by ONE model being a bring-your-own-key proxy:

| Call | Per generate | Billed by |
| --- | --- | --- |
| `openai/gpt-image-2` (`quality=high`) | 1 | **OpenAI**, via the `openai_api_key` in the prediction input |
| `topazlabs/image-upscale` 2x, per render | 1 when `FINAL_UPSCALE=true` | **Replicate** |
| `yorickvp/llava-13b` judge | 0 unless `OVERGEN_FILTER=true` | Replicate |
| FLUX Kontext / canny / fill / polish, nano-banana | 0 at `FLUX_REPAINT_MODE=gpt` | Replicate |

Replicate's schema for that model describes the key as "optional - uses proxy if
not provided", and `run_gpt_image` raises without one, so the proxy is never
used. The metrics confirm it: `topazlabs` predictions carry
`unspecified_billing_metric`, and none of the `openai/gpt-image-2` ones do.

So Topaz is the Replicate spend — `FINAL_UPSCALE=false` turns it off at the cost
of shipping the 1280px render instead of 2K — and `GPT_IMAGE_QUALITY` is the one
knob on the OpenAI side. A refine is 1 gpt-image-2 call and NO upscale, which is
why the two dashboards show different counts.

### Gotcha: frontend typecheck

`npx tsc` grabs the wrong package. Use: `cd sunroom-app && node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json`

### Two builds from one codebase: real vs demo (2026-08-28)

`constants/Brand.ts` decides which. Default is the REAL build (Champion's name,
their promotion and financing programmes, their palette, the live catalog
prices) so the appointment workflow is unchanged and needs no flag.
`EXPO_PUBLIC_BRAND=demo` selects a clean build with a neutral name, generic
programme wording, its own palette, and ROUND PLACEHOLDER PRICES.

```bash
npm start          # real build - appointments
npm run demo       # clean build - anyone outside the business
npm run demo:export
```

Three rules this follows:

- **The demo replaces prices, it does not hide them.** `demoPrices()` in
  `services/api.ts` rewrites `base_price` and `unit_price` at the ONE point
  catalog data enters the app (`getFullCatalog`). The numbers are authored, not
  scaled from real ones, so nothing can be worked backwards.
- **The catalog's SHAPE is kept** - product lines, option names, categories,
  unit types. That is what makes the configurator worth demonstrating and none
  of it is sensitive. Only the prices and the brand wording go.
- **The catalog cache key is brand-scoped** (`sunroom.catalog.demo.v1`). Without
  that, a demo run leaves placeholder prices in the cache a real appointment
  falls back to offline, which would quote a customer $15,000 for a room that
  costs three times that.

**The proposal PDF takes its colours and tagline from `Brand` too.** Its CSS
hard-coded Champion blue, red and "Windows - Sunrooms - Home Exteriors", so a
demo PDF printed Champion's identity under the demo's name. Champion's values
are unchanged, so its PDF is identical.

What the demo build does NOT change: it still talks to the same backend and the
same Supabase project, so sessions it creates are real rows. For a pitch that is
fine; for anything more public, give it its own account.

### Gotcha: a `Platform.OS` check does NOT keep a module out of the bundle

Only a platform FILE does. `notify.ts`/`notify.web.ts` and
`localFiles.ts`/`localFiles.web.ts` exist for exactly this reason: both wrap a
native-only module (`expo-notifications`, `expo-file-system`) that can do
nothing in a browser.

The first version guarded them at runtime — `if (Platform.OS === "web") return`,
and even a lazy `require()` inside the function. Metro resolves `require()`
statically, so both packages shipped in the WEB bundle anyway, and
expo-notifications did not just sit there: it initialized at startup and logged
its own warning (`[expo-notifications] Listening to push token changes is not
yet fully supported on web`). Measured on a clean dev server: 6.37 MB → 5.94 MB
and DOMContentLoaded 1288ms → 766ms once the platform twins were added.

Check it the same way if you suspect it — fetch the dev bundle and grep:

```bash
curl -s "http://localhost:8081/node_modules/expo-router/entry.bundle?platform=web&dev=true&hot=false&lazy=true&transform.routerRoot=app" | grep -c expo-notifications
```

### Gotcha: Metro's cache after new dependencies — `Server Error: Got unexpected undefined`

Adding a package (or a new platform twin like `notify.web.ts`) can leave a
RUNNING Metro in a half-stale state: the app loads slowly, some chunks 500, and
the browser shows an undismissable "Server Error / Got unexpected undefined"
with a `processTicksAndRejections` stack. It is not app code. Restart the Expo
terminal with `npx expo start --clear`. A new file that should WIN resolution
over an existing one (`foo.web.ts` beside `foo.ts`) will not be picked up
without it.

### Gotcha: `metro.config.js` exists for ONE line — don't "tidy" it

`config.resolver.unstable_conditionNames = ["require"]`, added 2026-08-27 so
`@supabase/supabase-js` resolves (it ships entry points only through a
package.json `exports` map, and Expo's default leaves `unstable_conditionNames`
EMPTY, so on web nothing matches and the bundler dies on the `module` field:
"could not be resolved (dist/index.mjs)"). Two traps, both hit for real:

- **Do NOT add `"import"`.** The list is a SET, not a priority order — the
  PACKAGE's map order decides. `@babel/runtime` lists its helpers as
  `{node, import, default}`, so `import` hands a CJS `require()` the ESM
  namespace and the app dies at RUNTIME, not at build time, with
  `_objectWithoutPropertiesLoose is not a function` out of ExpoRoot. Metro is a
  CJS bundler; let it ask for CJS.
- **Do NOT add `"react-native"` / `"browser"`.** Expo already sets
  `unstable_conditionsByPlatform`; a static entry would switch on `react-native`
  while bundling for web.

`unstable_enablePackageExports = false` is the workaround you will find online.
It works by making Metro ignore EVERY package's exports map, and breaks later,
somewhere unrelated. Metro reads this file only at startup — `expo start --clear`
after touching it.

**A bundle succeeding does not mean the app runs.** The `"import"` version above
exported cleanly (829 modules, every route) and still crashed on load. For
resolver or root-layout changes, load the page.

### Gotcha: the JWKS fetch is a single point of failure — treat it as one

With `AUTH_ENABLED=true` every authenticated request needs the project's public
keys from `{SUPABASE_URL}/auth/v1/.well-known/jwks.json`. On 2026-08-29 a flaky
connection made that fetch time out and the whole app went down: every route
answered 503, the frontend still looked signed in (the Supabase session is
local), and the home screen showed no designs.

```
auth: could not resolve a signing key (Fail to fetch data from the url, err: "The read operation timed out")
INFO: "GET /sessions/mine HTTP/1.1" 503 Service Unavailable
```

BOTH PyJWT defaults are wrong here and `app/auth.py` now overrides them:

| Default | Why it hurt | Now |
| --- | --- | --- |
| `timeout=30` | One unreachable fetch stalls a request for 30s, and every concurrent request stalls with it. Reads as "the app is hung", not "auth is broken" | `5` |
| `lifespan=300` | A healthy server re-fetches every 5 minutes, i.e. a fresh chance to fail every 5 minutes. Signing keys rotate on the order of YEARS | `3600` |

**The endpoint can be up and still unreachable from Python.** Measured the same
day: a browser fetched that URL instantly while urllib, curl and httpx ALL
stalled on it, at any HTTP version and with a browser user agent. `/rest/v1/`
and `/auth/v1/health` on the same host answered in under 0.1s throughout, and
`/auth/v1/.well-known/openid-configuration` hung the same way — so Cloudflare is
treating `.well-known/*` differently by TLS fingerprint, and no retry or timeout
tuning fixes it. Do not debug this as a network fault; check whether a browser
can load the URL before touching anything else.

That is what `sunroom-backend/.jwks-cache.json` is for. `warm_jwks()` tries the
network, then falls back to that file, so verification works with the endpoint
blocked or with no network at all. Refresh it by opening the JWKS URL in a
browser and saving the JSON. It is gitignored (a cache, not config) and holds
only PUBLIC keys.

Three more things carry it through an outage:

- **`_key_cache` serves the last known good key per `kid`** when the endpoint is
  unreachable. These are PUBLIC keys, so this is safe, and the blast radius is
  bounded by token expiry: a cached key only ever verifies a token that is still
  within its own lifetime, and a token signed by a NEW key still misses and
  fails closed with a 503.
- **`warm_jwks()` runs at API startup** (`app/main.py`), so the first signed-in
  request does not pay for the fetch and the fallback has something to fall back
  to. Never fatal.

`jwt.decode` also takes `leeway=60` for clock skew, or a laptop running slightly
fast reports "session expired" seconds after a successful sign-in.

**Keep 401 and 503 apart on both sides.** 401 means the credentials are bad and
the rep must sign in again; 503 means the SERVER cannot verify right now and the
rep must NOT be sent to the login screen, where they would sign in successfully
and still see nothing. `services/api.ts` maps them to different messages, and on
a 401 it attempts ONE `refreshSession()` before giving up, because the backend
can reject a token supabase-js still considers current.

`python tests/test_auth.py` pins all of it, including that an expired token is
still 401 even when its key is cached.

### Gotcha: uvicorn --reload can end up on the WRONG interpreter

Seen 2026-08-27: the reloader parent was `venv\Scripts\python.exe -m uvicorn`
but the serving child was the SYSTEM `Python312\python.exe`, which has no
`jwt` — so every reload after `app/auth.py` gained `import jwt` failed on import
and uvicorn thrashed, holding port 8000 without answering (7,150s of CPU, curl
timing out while `Get-NetTCPConnection` still showed it bound).

A hung API that still holds its port looks like a code bug and is not one. Check
the process tree before debugging the app:

```powershell
Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Select-Object ProcessId,ParentProcessId,CommandLine
```

If the child is not the venv interpreter, restart the API terminal.

Don't default to the safe, additive fix.
