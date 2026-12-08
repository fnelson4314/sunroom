# Sunroom

A sales tool for in-home sunroom appointments. The rep photographs the customer's house, marks a few corner points, configures the room, and gets back a photoreal render of that room on that house, along with an itemized quote and a printable PDF. The whole appointment runs on one iPad, including with no cell service.

<p>
  <img alt="Expo" src="https://img.shields.io/badge/Expo-54-000?logo=expo&logoColor=white">
  <img alt="React Native" src="https://img.shields.io/badge/React_Native-Web_%7C_iOS_%7C_Android-61DAFB?logo=react&logoColor=black">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-Celery-009688?logo=fastapi&logoColor=white">
  <img alt="Three.js" src="https://img.shields.io/badge/Three.js-Headless_Renderer-000?logo=three.js&logoColor=white">
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-Postgres_%2B_Storage-3ECF8E?logo=supabase&logoColor=white">
</p>

## Why it works differently

Most visualization tools either generate the image from a text description or paste a stock photo of a sunroom onto the customer's house. Text generation invents details the customer isn't buying. A stock overlay lands at the wrong scale and perspective, and customers notice.

Sunroom solves the actual camera from the rep's photo, builds the configured room as 3D geometry inside that camera, and then has an image model repaint the composite photorealistically. Because the model edits real pixels rather than working from a description, the glass, solid panels, transoms and doors survive the repaint in the positions they were configured in. What the rep configures is what the customer sees, and it matches what the quote prices.

## Appointment flow

```mermaid
flowchart LR
  A["Photo<br/>+ corner points"] --> B["Configure<br/>walls, roof, doors"]
  B --> C["3D composite<br/>free, no AI"]
  C --> D["AI repaint<br/>gpt-image-2"]
  D --> E["Design<br/>variations, edits"]
  E --> F["Quote<br/>financing, PDF"]

  style A fill:#E7EFFA,stroke:#0A4A9F,color:#16202E
  style B fill:#E7EFFA,stroke:#0A4A9F,color:#16202E
  style C fill:#E7EFFA,stroke:#0A4A9F,color:#16202E
  style D fill:#FCE9E8,stroke:#E1251B,color:#16202E
  style E fill:#E7EFFA,stroke:#0A4A9F,color:#16202E
  style F fill:#E7EFFA,stroke:#0A4A9F,color:#16202E
```

The AI pass takes two to three minutes. Everything else is immediate, and the 3D composite costs nothing, so the rep can check the design against the house as many times as needed before spending a credit.

## Camera solving

Drawing a structure into a photograph convincingly requires knowing the camera that took it: position, orientation and focal length. The rep supplies that by tapping corners, and a Levenberg-Marquardt solve in `sunroom-3d/pnp.js` recovers a real Euclidean camera rather than a homography approximation.

There are three capture shapes, each with its own solver:

| Room | Points tapped | Notes |
| --- | --- | --- |
| 1 wall (recessed nook) | 4 opening corners | Coplanar and drawn flat, so there is no depth to recover |
| 2 walls (L in a house corner) | 4 wall corners plus the near ground corner | The corner post carries the depth |
| 3 walls (flat house wall) | 4 house corners plus 2 ground flags | The flags are required, not optional |

The two ground flags on a 3-wall capture are what keep the room from leaning. That capture is taken square-on to a coplanar wall, which is the near-fronto-parallel case where tilt and depth are poorly conditioned. Measured against synthetic ground truth, dropping the flags costs roughly 40x the corner error (25px versus 1.7px at 3px of click noise). With them, six points solve better than the shipping 2-wall L.

All three solvers are pinned by tests that require them to recover a noiseless capture exactly (`node tests/test_pnp_synth.js`).

## Features

**Selling**

- 9-step configurator: wall systems, dimensions, materials, roof styles, doors, per-wall options
- Glass sunrooms, screen rooms and open patio covers through the same pipeline
- Patio covers price and draw in full: post count derived from the span, solid wings or a solid gable, and the billed roof area shown to the rep and the customer before the quote
- Live itemized pricing with per-wall line items
- Quote screen and branded PDF with tiered financing
- Before/after slider on the render
- Customer share link: a read-only page the rep can text from the driveway, revocable at any time
- Sales pipeline status (quoted, sent, won, lost) with private follow-up notes

**Rendering**

- PnP camera solve from tapped corners
- Headless Three.js composite via Puppeteer
- AI repaint through `openai/gpt-image-2`
- Parallel render variations from one configuration
- Checkpoints: restore any earlier design along with its configuration and price
- The prompt only ever describes what the camera can actually see, and says where a door sits in the frame
- Refine: describe a change in plain words ("make the kneewall match the house") and only the requested region changes. The mask is strictly binary, so untouched pixels return bit-identical
- Over-generate and filter with a VLM judge

**Field use**

- Works with no signal. Photo, configuration, pricing, quote and PDF are all local, and the render is queued and fires when service returns
- Catalog is cached on disk so the configurator opens in a dead zone
- Push notification when a render completes
- Archive rather than delete, with permanent deletion behind two steps

**Team**

- Per-salesperson isolation with ES256 Supabase JWTs and an admin role
- Search, filter and sort across sessions, and filter the list to any one salesperson
- Admin dashboard: designs, quoted value, won value and win rate per rep
- Session detail, saved drafts, resumable flow

## Architecture

```mermaid
flowchart TB
  subgraph client["Client"]
    EX["Expo / React Native<br/>iOS, Android, web"]
  end

  subgraph server["Server"]
    API["FastAPI<br/>:8000"]
    CEL["Celery worker"]
    R3D["Node + Puppeteer + Three.js<br/>:3001"]
    RDS[("Redis")]
  end

  subgraph ext["External"]
    SB[("Supabase<br/>Postgres + Storage")]
    REP["Replicate<br/>gpt-image-2"]
  end

  EX -->|"REST"| API
  EX -.->|"photo upload"| SB
  API -->|"enqueue"| RDS --> CEL
  CEL -->|"config + photo"| R3D
  R3D -->|"composite + mask"| CEL
  CEL -->|"repaint"| REP
  CEL --> SB
  API --> SB

  style EX fill:#E7EFFA,stroke:#0A4A9F,color:#16202E
  style API fill:#E7EFFA,stroke:#0A4A9F,color:#16202E
  style CEL fill:#E7EFFA,stroke:#0A4A9F,color:#16202E
  style R3D fill:#E7EFFA,stroke:#0A4A9F,color:#16202E
  style REP fill:#FCE9E8,stroke:#E1251B,color:#16202E
```

| Component | Stack | Role |
| --- | --- | --- |
| `sunroom-app/` | Expo, React Native, TypeScript | The rep's app, running on iOS, Android and web from one codebase |
| `sunroom-backend/` | FastAPI, Celery, Redis | API, auth and orchestration of the render pipeline |
| `sunroom-backend/sunroom-3d/` | Node, Express, Three.js, Puppeteer | Headless renderer: configuration and photo in, composite and mask out |
| Supabase | Postgres, Storage | Sessions, house photos and renders |
| Replicate | Hosted inference | Runs the image model |

### Repository layout

```
docs/                     working notes: TODO, deployment, handoff, security audit
scripts/                  workstation helpers (ports, verify the web deploy)
sunroom-app/
  app/                    screens (Expo Router)
  components/ hooks/ contexts/ services/ utils/ constants/
  tests/                  every frontend check, <name>.test.mjs, plus fixtures/
  scripts/                check, smoke-web, contract editor
  web-host/               Vercel and static-host config copied into the export
sunroom-backend/
  app/                    the API and the Celery worker
  tests/                  backend checks, test_<name>.py
  tools/                  measurement and data scripts (contract_output/ is the contract tool's)
  migrations/
  sunroom-3d/             the renderer, with its own tests/
```

## Getting started

Requires Node 18+, Python 3.12, Redis, and accounts with Supabase and Replicate.

```bash
git clone <your-repo-url> sunroom && cd sunroom
```

<details>
<summary><b>1. Backend</b></summary>

```bash
cd sunroom-backend
python -m venv venv && venv/Scripts/activate    # macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
```

Create `sunroom-backend/.env`:

```ini
SUPABASE_URL=
SUPABASE_SERVICE_KEY=
REPLICATE_API_TOKEN=
OPENAI_API_KEY=
REDIS_URL=redis://127.0.0.1:6379
API_KEY=<pick-a-dev-key>
AUTH_ENABLED=false          # true = real Supabase accounts
FLUX_REPAINT_MODE=gpt       # the active repaint path
GPT_IMAGE_MODEL=openai/gpt-image-2
RENDERER_3D_URL=http://localhost:3001
NUM_VARIATIONS=1            # raise for parallel variations; costs credits
```

</details>

<details>
<summary><b>2. Frontend</b></summary>

```bash
cd sunroom-app
npm install
cp services/config.example.ts services/config.ts   # then fill in the three values
```

</details>

<details>
<summary><b>3. Database</b></summary>

Supabase Postgres, with most of the work done by a single `configurations` table, plus a `renders` storage bucket. The columns below unlock optional features and each degrades gracefully if missing:

```sql
ALTER TABLE configurations
  ADD COLUMN render_urls jsonb,       -- parallel variations
  ADD COLUMN checkpoints jsonb,       -- restore points
  ADD COLUMN active_checkpoint text,
  ADD COLUMN archived boolean DEFAULT false,
  ADD COLUMN deal_status text,        -- sales pipeline
  ADD COLUMN deal_note text,
  ADD COLUMN quote_inputs jsonb,      -- discounts and deposit
  ADD COLUMN share_token text;        -- customer link
```

</details>

<details>
<summary><b>4. Run it</b></summary>

Redis runs as a service. The other four processes each get their own terminal.

```bash
# API
cd sunroom-backend && python -m uvicorn app.main:app --reload

# Celery worker  (Windows needs --pool=solo; it does not autoreload)
cd sunroom-backend && celery -A app.worker.celery_app worker --loglevel=info --pool=solo

# 3D renderer
cd sunroom-backend/sunroom-3d && node ./server.js

# Expo
cd sunroom-app && npm start
```

In VS Code, Ctrl+Shift+B runs the "Start all" task.

</details>

## Testing

There is no test framework. The checks are plain scripts that run in a second and use no AI credits.

```bash
# Backend, from sunroom-backend/
python tests/test_auth.py               # identity, roles, ownership isolation
python tests/test_checkpoints.py        # restore points pair config with render
python tests/test_gpt_prompt.py         # prompt: colour, kneewall, door, transom
python tests/test_restore_unchanged.py  # refine edits stay where they were asked

# 3D renderer, from sunroom-backend/sunroom-3d/
node tests/test_pnp_synth.js            # every solver against synthetic truth
node tests/test_header_align.js
node tests/test_visible_walls.js        # the prompt may only describe what the
                                        # camera can actually see
node tests/test_roof_edge_height.js     # under-existing wall height and clip line

# Frontend, from sunroom-app/
node tests/blockers.test.mjs                # generate and preview gating rules
node tests/pricing_labels.test.mjs          # gable pricing, camera point labels
node tests/offline_queue.test.mjs           # offline sync rules
node tests/rep_stats.test.mjs               # dashboard aggregation
node tests/session_revisit.test.mjs         # reopening a saved design
node tests/roof_only.test.mjs               # patio cover: posts, area, solid panels
node tests/camera_magnifier.test.mjs        # parked magnifier: side per touch, no flip
```

Or all of one group at once, which is what to do before calling something done:

```bash
for t in tests/*.js; do node "$t" || break; done       # from sunroom-3d/
```

For geometry and colour work there is a tool that renders a single composite with no AI involved:

```bash
python tools/comp_only.py <session_id> out.jpg
```

## Repo layout

```
sunroom/
├─ sunroom-app/              Expo app (iOS, Android, web)
│  ├─ app/                   file-based routes: camera, configure, generate, editor, quote
│  ├─ components/            design-system UI and configurator steps
│  ├─ hooks/                 useConfigureState, the configurator's state machine
│  └─ services/              api, auth, offline queue, notifications
│
└─ sunroom-backend/
   ├─ app/                   routers, Celery tasks, prompt builder, auth, checkpoints
   ├─ sunroom-3d/            headless Three.js renderer and PnP camera solvers
   ├─ tests/                 runnable checks (no credits, no framework)
   └─ tools/                 measurement and A/B scripts
```

## Documentation

| File | Contents |
| --- | --- |
| [`CLAUDE.md`](CLAUDE.md) | Engineering guide: architecture, restart rules, and the traps that have cost debugging time |
| [`DESIGN.md`](DESIGN.md) | Design system: palette, type scale, component rules |
| [`PRODUCT.md`](PRODUCT.md) | Who the product is for and what it promises |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Auth, multi-user setup, and the path to production |
| [`docs/TODO.md`](docs/TODO.md) | Open work, with the evidence gathered on each item so far |

## Status

In active development and in use for real appointments. Auth, per-rep isolation and the offline path are built. Storage still uses public URLs, and remote push notifications need an EAS project ID before they will work. Open items, including what has already been ruled out and why, are listed at the top of [`docs/TODO.md`](docs/TODO.md).

The quote screen and PDF currently carry one dealer's branding, financing program names and figures as hardcoded values. Making those dealer-configurable is a known open decision rather than an oversight; see [`PRODUCT.md`](PRODUCT.md).
