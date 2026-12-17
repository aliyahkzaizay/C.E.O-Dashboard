BEGIN;

ALTER TABLE public.events
  ADD COLUMN ends_at timestamptz,
  ADD CONSTRAINT events_end_after_start CHECK (ends_at IS NULL OR ends_at > starts_at);

GRANT INSERT (ends_at), UPDATE (ends_at) ON TABLE public.events TO authenticated;

COMMIT;
