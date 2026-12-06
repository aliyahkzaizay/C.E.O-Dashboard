BEGIN;

-- Officers previously received column-level write grants before location was added.
-- The existing club officer policies still decide which rows they can write.
GRANT INSERT (location), UPDATE (location) ON TABLE public.events TO authenticated;

COMMIT;
