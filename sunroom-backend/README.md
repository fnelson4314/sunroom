# sunroom-backend

FastAPI API + Celery worker + the headless 3D renderer. `CLAUDE.md` at the repo
root is the real documentation — architecture, the pipeline, and every hard-won
gotcha. This file is just the map.

## Layout

```
app/            the service itself — routers, tasks, prompt builder, auth
sunroom-3d/     Node/Express + Puppeteer renderer (port 3001)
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

`sunroom-3d/tests/` holds the renderer's own checks. Two are pure and fast
(`test_header_align.js`, `test_pnp_synth.js`); the rest drive Puppeteer or need
a session, so they are slower and some are eyeball tools rather than asserts.

## Tools

Measurement and comparison scripts, not tests. All free except `ab_fidelity.py`.

| File | Does |
| --- | --- |
| `comp_only.py` | renders ONE composite for a session, no AI — the workhorse |
| `comp_harness.py` | the single renderer-payload builder every tool imports |
| `measure_kneewall.py` | how much of the drawn kneewall a render kept |
| `ab_fidelity.py` | A/B repaint models on a real session (**costs credits**) |
| `ab_kontext.py`, `ab_models.py` | older model comparisons (previous architecture) |
| `tune_consistency.py` | canny-era guidance/scale sweep |
| `ab_out/` | saved outputs from the kontext-vs-canny A/B that TODO.md cites |

**Do not hand-copy the renderer payload.** `comp_harness.py` exists because
three separate bugs came from a harness building it slightly wrong (mountHeight
units, solid styles, repaintMode). Import it.
