ALTER TABLE public.events
  ADD COLUMN location text CHECK (char_length(location) <= 200);
