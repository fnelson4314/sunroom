-- When the worker claimed the current generation (QA 2026-10-29, finding 4).
-- /generate/ refuses a second start while a claim is younger than 15 minutes,
-- instead of queueing a job the claim would silently drop. Older than that is
-- a worker that died mid-run, and a new start is let through.
ALTER TABLE configurations ADD COLUMN IF NOT EXISTS generating_since timestamptz;
