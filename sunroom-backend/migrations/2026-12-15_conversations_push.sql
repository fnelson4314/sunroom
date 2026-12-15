-- Conversations per rep, and push notifications to managers (user, 2026-12-15:
-- "pick through all the salesmen that are messaging you. Just like how
-- iMessage is ... the conversations get saved", and a phone notification when
-- a rep messages a manager).
--
-- A conversation is every message with one rep (rep_id), across all of their
-- designs. session_id is now only "which design this was about", so:
--   - it can be empty: a rep can message from Home, a manager from the inbox;
--   - deleting a design KEEPS its messages (it used to cascade them away, and
--     a discarded live design took its chat with it).
-- Compatible with the backend before this change: it always sends a session.
alter table session_messages alter column session_id drop not null;
alter table session_messages drop constraint if exists session_messages_session_id_fkey;
alter table session_messages
  add constraint session_messages_session_id_fkey
  foreign key (session_id) references configurations(id) on delete set null;
create index if not exists session_messages_rep on session_messages (rep_id, created_at);

-- One row per device that may be notified: the Expo push token and whose
-- device it is. Written only by the backend (service key); RLS on, no
-- policies, like session_messages.
create table if not exists push_tokens (
  token text primary key,
  salesperson_id text not null,
  platform text,
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_owner on push_tokens (salesperson_id);
alter table push_tokens enable row level security;
