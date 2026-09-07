# Separating dev from production

Today there is ONE Supabase project and both the deployed app and the dev
machine read and write it. Two consequences, both real:

- A rep signing in to the deployed app sees the 77 test sessions, including
  ones named "failing roof only error", "Three wall test" and "LORA three
  season ue 45".
- Anything done locally — including a test generation, an archived row, a
  minted share link — happens to live data.

## The plan: the NEW project becomes production

The existing project stays as DEV, keeping all 77 sessions and ~1.1GB of test
renders. Production starts empty.

The other direction (new project = dev) was rejected: it would mean cleaning
test rows out of production by hand, and "delete the rows that look like tests"
against live customer data is exactly the operation you do not want to get
wrong. Starting production empty needs no deletions at all.

## What moves, and what does not

| | moves? | why |
| --- | --- | --- |
| `product_lines` (3), `options` (140) | **yes** | the real pricing and the prompt fragments |
| `dimensions` (0 rows) | table only | empty, but `catalog.py` queries it |
| `configurations` (77) | **no** | all test data — that is the point |
| storage objects (~1.1GB) | **no** | renders/photos/masks/debug of test sessions |
| auth accounts (2) | **no** | recreate; invite-only, so this is deliberate |
| buckets | recreate | only `renders` is used — `thumbnails` and `models` are referenced nowhere in the code |

## Steps

**1. Create the project.** Supabase -> New project. Same region as Railway
(`atl1`/us-east) so the backend is not talking across a continent on every
query.

**2. Schema.** SQL Editor -> paste `migrations/001_schema.sql` -> Run. It was
written by reading the live dev tables, not from the migration notes in
CLAUDE.md, which had drifted.

**3. Storage.** Create ONE public bucket named `renders`, 20MB limit, allowed
mime `image/jpeg,image/png`. It must be PUBLIC: the share page, the renderer and
Celery all fetch by plain URL. The app creates the `renders/`, `house-photos/`,
`masks/` and `debug-composites/` prefixes on first use.

**4. Catalog.**

    TARGET_SUPABASE_URL=https://<new>.supabase.co \
    TARGET_SUPABASE_SERVICE_KEY=<new secret key> \
    python tools/copy_catalog.py            # dry run first, then --apply

IDs are preserved on purpose: `options.id` is what a saved design stores in
`selected_options` and `draft_state`, so fresh ids would turn every stored
option reference into a dangling one.

**5. Accounts.** Authentication -> Users -> add each rep. There is no signup UI
on purpose; the login screen is invite-only. For an admin, set
`app_metadata = {"role": "admin"}` — **`app_metadata`, never `user_metadata`**,
because the user can write the latter themselves.

**6. Point production at it.** Railway, on BOTH `sunroom-backend` and
`sunroom-celery`: `SUPABASE_URL` and `SUPABASE_SERVICE_KEY`. Then **force a
deploy** — setting a variable does not restart the process, which has already
caused two wasted debugging rounds (see RAILWAY.md).

**7. Rebuild the web bundle.** `SUPABASE_URL` and `SUPABASE_ANON_KEY` are baked
into `sunroom-app/services/config.ts` at BUILD time, so production needs its own
build:

    EXPO_PUBLIC_API_URL=https://sunroom-backend-production.up.railway.app \
      npm run export:web

and redeploy `dist-web`. **The dev machine keeps pointing at the dev project**,
which is the whole point — but note `config.ts` is a single file, so switching it
per environment needs care (see the open question below).

**8. Verify** before letting anyone in:

- sign in as a rep on the deployed app -> session list is **empty**
- the configurator loads product lines and options with the right prices
- one free preview (costs nothing) -> proves api -> renderer
- a share link minted in dev does NOT resolve against production

## Open question: `config.ts` is not environment-aware

`EXPO_PUBLIC_API_URL` made the API URL per-build, but `SUPABASE_URL` and
`SUPABASE_ANON_KEY` still come from `services/config.ts`, which is a single
gitignored file. A production build therefore means editing that file, building,
and editing it back — exactly the manual step that ships the wrong value one
day. The fix is the same pattern already used for the API URL:

    export const SUPABASE_URL =
      process.env.EXPO_PUBLIC_SUPABASE_URL || <dev default from config.ts>;

Not done yet, because it changes how every developer's local build resolves its
credentials and should be a deliberate change rather than a side effect of this
migration.

## What this does NOT solve

- **Cost.** Two projects, two free tiers or two paid ones.
- **Auth accounts are separate.** A rep who exists in dev does not exist in
  production, and vice versa.
- **The dev project keeps ~1.1GB of test renders** and will keep growing.
  Unrelated to this split, but worth a clear-out at some point.
