-- Reps report a bug, ask for a change to an existing feature, or suggest a new
-- one; the owner reviews them on the Feedback dashboard (app/feedback.tsx).
-- RLS on with NO policies, like every other table: only the backend's service
-- key reads or writes it.
create table if not exists feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('bug', 'change', 'feature')),
  description text not null,
  -- What the agent is handed on approve. Starts as the description; the owner
  -- rewrites it on the dashboard when the rep's wording is not enough.
  prompt text,
  status text not null default 'new'
    check (status in ('new', 'approved', 'denied', 'done')),
  submitter_id text not null,
  submitter_email text,
  submitter_name text,
  session_id uuid,
  context jsonb,
  decided_at timestamptz
);
create index if not exists feedback_created_at on feedback (created_at desc);
alter table feedback enable row level security;
