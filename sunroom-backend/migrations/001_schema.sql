-- Full schema for a FRESH Supabase project (the production one).
--
-- Written 2026-09-07 by reading the live dev project, not by replaying the
-- migration notes in CLAUDE.md — those describe columns added over time and had
-- drifted from what the table actually holds. Every column below was observed
-- on a real row.
--
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> Run.
--
-- Ids are uuid with a default, because the app inserts rows WITHOUT supplying
-- an id and reads `id` straight back off the insert.

create extension if not exists "pgcrypto";

-- ── catalog ─────────────────────────────────────────────────────────────────
-- Read-only to the app. Its CONTENT is the real pricing and the prompt
-- fragments, so it has to be copied across (tools/copy_catalog.py), not
-- re-entered by hand.

create table if not exists product_lines (
  id            uuid primary key default gen_random_uuid(),
  product_name  text not null,
  wall_system   text,                       -- "2_inch" | "4_inch" | "6_inch"
  description   text,
  base_price    double precision default 0,
  is_active      boolean default true,
  sort_order    integer default 0,
  model_url     text,
  thumbnail_url text,
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);

create table if not exists options (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  category        text,
  -- NULL means "applies to every product line". Most rows are NULL.
  product_line_id uuid references product_lines(id) on delete set null,
  unit_price      double precision default 0,
  unit_type       text,                     -- "each" | "sq_ft" | "lin_ft" | ...
  -- Feeds prompt_builder.py. NULL for anything that only affects the quote.
  prompt_fragment text,
  affects_visual  boolean default false,
  is_active       boolean default true,
  sort_order      integer default 0,
  thumbnail_url   text,
  created_at      timestamptz default now()
);

-- Empty in dev (0 rows) but catalog.py queries it, so it must EXIST.
create table if not exists dimensions (
  id              uuid primary key default gen_random_uuid(),
  product_line_id uuid references product_lines(id) on delete cascade,
  min_width       double precision,
  max_width       double precision,
  min_depth       double precision,
  max_depth       double precision,
  created_at      timestamptz default now()
);

-- ── sessions ────────────────────────────────────────────────────────────────
-- One row per design. `status` is the GENERATION state machine
-- (saved_draft | active | queued | generating | complete | failed);
-- `archived` and `deal_status` are SEPARATE columns on purpose, because a lost
-- deal and an unfinished draft are different facts and a row can be both.

create table if not exists configurations (
  id                uuid primary key default gen_random_uuid(),
  -- Stamped from the verified identity, never from the client.
  salesperson_id    text,
  product_line_id   uuid references product_lines(id) on delete set null,
  selected_options  jsonb,
  session_name      text,
  customer_name     text,
  customer_email    text,
  -- Prints on the CUSTOMER's quote. Not to be confused with deal_note.
  notes             text,
  status            text default 'active',
  task_id           text,

  -- The whole configurator state. Rewritten wholesale by the auto-save, which
  -- is why nothing new is ever added to it — see quote_inputs and deal_note.
  draft_state       jsonb,

  house_photo_url   text,
  render_url        text,
  render_urls       jsonb,
  total_price       double precision,

  -- Ceiled feet, derived at write time. Home, session detail, the quote's
  -- PROJECT SPECS and the customer's share page all read these.
  width_ft          double precision,
  depth_ft          double precision,
  height_ft         double precision,

  -- Restore points: [{id,label,created_at,draft_state,render_urls,render_url,
  -- total_price,render_key}]. The live columns above always mirror the active
  -- one, which is what lets every screen ignore checkpoints entirely.
  checkpoints       jsonb,
  active_checkpoint text,

  archived          boolean default false,
  deal_status       text,
  -- The rep's PRIVATE note. Never rendered on the customer's page.
  deal_note         text,
  -- Quote discounts/deposit. Its own column because draft_state is rewritten
  -- wholesale and that has destroyed sessions before.
  quote_inputs      jsonb,
  -- Customer share link. NULL means not shared.
  share_token       text,

  refine_status     text,
  refine_error      text,

  created_at        timestamptz default now(),
  updated_at        timestamptz default now()
);

-- The share route looks a session up BY this token, unauthenticated. Unique so
-- one token can never resolve to two designs; partial so the many NULLs (most
-- sessions are never shared) do not collide with each other.
create unique index if not exists configurations_share_token_key
  on configurations (share_token) where share_token is not null;

-- Home lists by owner, newest first, on every focus.
create index if not exists configurations_salesperson_created_idx
  on configurations (salesperson_id, created_at desc);

-- ── Row-Level Security ──────────────────────────────────────────────────────
-- The backend uses the SERVICE key, which bypasses RLS entirely, so isolation
-- between reps is enforced in application code (auth.load_owned_session) and
-- NOT here. RLS is still enabled as a backstop: it means the anon key — which
-- ships inside the public web bundle — cannot read these tables directly even
-- if someone points it at the REST API.
alter table configurations enable row level security;

-- The catalog IS public: the app fetches it with the anon key before sign-in.
alter table product_lines enable row level security;
alter table options       enable row level security;
alter table dimensions    enable row level security;

drop policy if exists "catalog readable by anyone" on product_lines;
create policy "catalog readable by anyone" on product_lines for select using (true);
drop policy if exists "catalog readable by anyone" on options;
create policy "catalog readable by anyone" on options       for select using (true);
drop policy if exists "catalog readable by anyone" on dimensions;
create policy "catalog readable by anyone" on dimensions    for select using (true);

-- No policy on configurations: with RLS on and no policy, the anon key can read
-- NOTHING, which is the intent. The service key is unaffected.
