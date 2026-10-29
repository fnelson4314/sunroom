# sunroom-backend

FastAPI API + Celery worker + the headless 3D renderer. `CLAUDE.md` at the repo
root is the real documentation — architecture, the pipeline, and every hard-won
gotcha. This file is just the map.

## Layout

```
app/            the service itself — routers, tasks, prompt builder, auth
sunroom-3d/     Node/Express + Puppeteer renderer (port 3001)
                  /render     the composite (Puppeteer)
                  /scene      the 3D viewer's solved scene — no browser, no image
                  /scene.html the viewer page itself
                NO AUTH of its own: keep it off the public network. The app
                reaches /scene and /scene.html through API relays.
  tests/        renderer + camera-solver checks
tests/          runnable checks for the Python side
tools/          measurement + A/B scripts (see "Tools" below)
requirements.txt
.env            secrets and pipeline switches — gitignored, never commit
```

`tests/` and `tools/` both add the repo root to `sys.path` themselves, so run
them from **this directory**:

```bash
python tests/test_auth.py
python tools/comp_only.py <session_id> out.jpg
```

## Running it

Four processes, four terminals (Redis is a Windows service, not a terminal):

```bash
python -m uvicorn app.main:app --reload                              # API
celery -A app.worker.celery_app worker --loglevel=info --pool=solo   # worker
node ./server.js                                                     # from sunroom-3d/
```

`.vscode/tasks.json` starts all four ("Start all", Ctrl+Shift+B).

> The Celery worker does **not** autoreload. Restart it after editing
> `tasks.py`, `prompt_builder.py`, `auth.py`, `config.py`, or anything they
> import. See the restart table in `CLAUDE.md` — getting this wrong silently
> renders from stale code.

## Tests

No framework: each file is a plain script that asserts and exits non-zero. None
of them spend AI credits, and only `test_gpt_ratio.py` needs the network.

| File | Covers |
| --- | --- |
| `test_auth.py` | identity, roles, ownership isolation, JWT verification |
| `test_checkpoints.py` | restore points — config↔render pairing, copy-back |
| `test_gpt_prompt.py` | the live gpt instruction: colour, kneewall, door, `door_t` |
| `test_prompt_builder.py` | the older long-prompt builder (kontext/canny path) |
| `test_restore_unchanged.py` | refine edits land where asked, nothing else moves |
| `test_gpt_ratio.py` | gpt-image-2 still accepts our aspect ratios (network) |
| `test_draft_load_columns.py` | `/sessions/draft/load` selects what the flow re-seed needs |
| `test_poll_timeout.py` | one prediction gets 5 min, then it is CANCELLED and retried |
| `test_retry_policy.py` | what a Celery retry may and may not retry |
| `test_render_timeout.py` | the `/render` client timeout outwaits the renderer's own |
| `test_mask_opacity.py` | the re-lock never blends a drawn pixel |
| `test_observability.py` | Sentry is off without a DSN, and announces via `print()` |
| `test_refine_source.py`, `test_session_create.py` | refine source, session insert |

`sunroom-3d/tests/` holds the renderer's own checks. Two are pure and fast
(`test_header_align.js`, `test_pnp_synth.js`); the rest drive Puppeteer or need
a session, so they are slower and some are eyeball tools rather than asserts.

Several are STRUCTURAL — they read `server.js` or `scene.html` as TEXT, because
the bug they catch cannot be caught any other way. `test_visible_walls.js`
(module scope, response pass-through), `test_clip_plane.js` (the composite path
never reads the viewer's fields, and `render3D` receives everything it uses from
`solveScene`), `test_roof_edges.js` (the edge bars stay unlit and dark),
`test_kneewall_run.js`. A renderer test that `require`s `server.js` also needs
its own `uncaughtException` handler or a failed assert is swallowed and the
runner prints PASS.

## Tools

Measurement and comparison scripts, not tests. All free except `ab_fidelity.py`.

| File | Does |
| --- | --- |
| `comp_only.py` | renders ONE composite for a session, no AI — the workhorse |
| `comp_harness.py` | the single renderer-payload builder every tool imports |
| `prompt_sweep.py` | prints the gpt instruction for ~38 config × camera combinations, through the REAL solveScene / visibleWalls / doorSpots / roofVisible. Read the output — this is how you see a clause that is merely true rather than useful. `prompt_sweep/configs.js` is the grid |
| `measure_kneewall.py` | how much of the drawn kneewall a render kept |
| `ab_fidelity.py` | A/B repaint models on a real session (**costs credits**) |
| `contract_output/` | what `contract_boxes.py` writes: each contract page with every box numbered, plus the box json |

The kontext-vs-canny A/B images that docs/TODO.md cites were removed from the
working tree on 2026-10-05 (a retired pipeline), and the FLUX-era scripts that
made them (`ab_kontext.py`, `ab_models.py`, `tune_consistency.py`, `prompt.txt`)
on 2026-10-29, with the done one-off `backfill_dimensions.py`. They are still in git:
`git show fb263cb:sunroom-backend/tools/ab_out/kontext_pro_s1111.jpg > out.jpg`.

**Do not hand-copy the renderer payload.** `comp_harness.py` exists because
three separate bugs came from a harness building it slightly wrong (mountHeight
units, solid styles, repaintMode). Import it.
