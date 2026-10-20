-- Live sessions, manager chat and extra photos (user, 2026-10-15).
--
-- auto_created: the row was made the moment the rep took the main photo, so a
--   manager can watch the design from the start. Cleared when the rep saves it
--   or generates. "Discard & leave" on Home deletes a row that is still true.
-- live: what the rep is doing right now ({screen, step, furthest, wall,
--   capture, at}), written by the presence heartbeat. Its own column because
--   draft_state is rewritten wholesale by the configurator's auto-save.
-- extra_photos: [{url, at}], the photos taken beyond the main one.
alter table configurations
  add column if not exists auto_created boolean not null default false,
  add column if not exists live jsonb,
  add column if not exists extra_photos jsonb;

-- One thread per session between the rep who owns it and the managers.
-- to_rep: sent by someone other than the session's owner. rep_id is the
-- owner at send time, so "unread for me" is one indexed query.
create table if not exists session_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  session_id uuid not null references configurations(id) on delete cascade,
  rep_id text,
  sender_id text not null,
  sender_name text,
  to_rep boolean not null,
  body text not null check (char_length(body) between 1 and 2000),
  read_at timestamptz
);
create index if not exists session_messages_session on session_messages (session_id, created_at);
create index if not exists session_messages_unread on session_messages (read_at) where read_at is null;
alter table session_messages enable row level security;

-- capture_image_url: a SCREENSHOT of the camera screen at Confirm -- the photo
-- with the guide lines, keep objects, roofline and numbered markers exactly as
-- the rep saw them -- for Print all (user, 2026-10-15). Applied separately.
alter table configurations add column if not exists capture_image_url text;

-- Instant updates: a private Realtime BROADCAST channel "live". A device that
-- writes something a watcher cares about sends {id, kind} on it and watchers
-- refetch through the API. The payload is a session id and a word, never
-- data: every row still goes through the backend. Applied separately.
create policy "live pings: signed-in can listen" on realtime.messages
  for select to authenticated
  using (realtime.topic() = 'live' and extension = 'broadcast');
create policy "live pings: signed-in can send" on realtime.messages
  for insert to authenticated
  with check (realtime.topic() = 'live' and extension = 'broadcast');
