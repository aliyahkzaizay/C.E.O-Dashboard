BEGIN;

CREATE TABLE public.event_series (
  series_id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations (organization_id),
  event_name text NOT NULL,
  event_type text,
  description text,
  location text,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  time_zone text NOT NULL,
  frequency text NOT NULL,
  interval_weeks integer NOT NULL,
  weekdays integer[] NOT NULL,
  end_date date,
  occurrence_count integer,
  generated_through date,
  first_event_id uuid,
  UNIQUE (organization_id, series_id)
);

ALTER TABLE public.event_series ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_series FROM PUBLIC, anon, authenticated;
CREATE INDEX event_series_ongoing_idx ON public.event_series (organization_id, series_id)
WHERE end_date IS NULL AND occurrence_count IS NULL;

ALTER TABLE public.events ADD COLUMN series_id uuid,
  ADD FOREIGN KEY (organization_id, series_id)
    REFERENCES public.event_series (organization_id, series_id);

-- Called only by the two officer RPCs. The watermark advances in the same
-- transaction as the inserts, so deleted or rescheduled events stay that way.
CREATE FUNCTION public.materialize_event_series(p_series_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  schedule public.event_series%ROWTYPE;
  local_start timestamp;
  local_end timestamp;
  first_day date;
  last_day date;
  meeting_day date;
  meeting_start timestamptz;
  meeting_end timestamptz;
  first_event uuid;
  inserted_event uuid;
  inserted_count integer := 0;
BEGIN
  SELECT * INTO STRICT schedule FROM public.event_series
    WHERE series_id = p_series_id FOR UPDATE;
  IF schedule.generated_through IS NOT NULL
     AND (schedule.end_date IS NOT NULL OR schedule.occurrence_count IS NOT NULL) THEN
    RETURN;
  END IF;

  local_start := schedule.starts_at AT TIME ZONE schedule.time_zone;
  local_end := schedule.ends_at AT TIME ZONE schedule.time_zone;
  first_day := local_start::date;
  last_day := COALESCE(schedule.end_date, CASE
    WHEN schedule.occurrence_count IS NOT NULL THEN first_day + schedule.interval_weeks * 7 * schedule.occurrence_count
    ELSE greatest(first_day, (now() AT TIME ZONE schedule.time_zone)::date) + interval '1 year'
  END::date);

  IF schedule.generated_through >= last_day THEN
    RETURN;
  END IF;

  first_event := schedule.first_event_id;
  FOR meeting_day IN
    SELECT candidate.day::date
    FROM generate_series(
      COALESCE(schedule.generated_through + 1, first_day)::timestamp,
      last_day::timestamp, interval '1 day'
    ) AS candidate(day)
    WHERE CASE schedule.frequency
      WHEN 'weekly' THEN extract(isodow FROM candidate.day) = extract(isodow FROM local_start)
      WHEN 'monthly' THEN extract(day FROM candidate.day) = extract(day FROM local_start)
      WHEN 'annually' THEN extract(month FROM candidate.day) = extract(month FROM local_start)
                      AND extract(day FROM candidate.day) = extract(day FROM local_start)
      WHEN 'custom' THEN (extract(isodow FROM candidate.day)::integer - 1) = ANY(schedule.weekdays)
        AND ((date_trunc('week', candidate.day)::date - date_trunc('week', local_start)::date) / 7)
            % schedule.interval_weeks = 0
    END
    ORDER BY candidate.day
    LIMIT COALESCE(schedule.occurrence_count, CASE WHEN schedule.end_date IS NOT NULL THEN 61 END)
  LOOP
    inserted_count := inserted_count + 1;
    IF schedule.end_date IS NOT NULL AND inserted_count > 60 THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Choose an earlier end date for up to 60 occurrences.';
    END IF;
    IF meeting_day = first_day THEN
      meeting_start := schedule.starts_at;
      meeting_end := schedule.ends_at;
    ELSE
      meeting_start := (local_start + (meeting_day - first_day) * interval '1 day') AT TIME ZONE schedule.time_zone;
      meeting_end := (local_end + (meeting_day - first_day) * interval '1 day') AT TIME ZONE schedule.time_zone;
      IF meeting_end <= meeting_start THEN
        meeting_end := meeting_start + (schedule.ends_at - schedule.starts_at);
      END IF;
    END IF;
    INSERT INTO public.events (
      organization_id, series_id, event_name, event_type, description, location, starts_at, ends_at, check_in_token
    ) VALUES (
      schedule.organization_id, schedule.series_id, schedule.event_name, schedule.event_type,
      schedule.description, schedule.location, meeting_start, meeting_end,
      translate(rtrim(encode(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()), 'base64'), '='), '+/', '-_')
    )
    RETURNING event_id INTO inserted_event;
    first_event := COALESCE(first_event, inserted_event);
  END LOOP;

  IF first_event IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'No occurrences match the repeat settings.';
  END IF;
  UPDATE public.event_series SET generated_through = last_day, first_event_id = first_event
  WHERE series_id = p_series_id;
END;
$$;

CREATE FUNCTION public.create_recurring_event(p_org_id uuid, p_series_id uuid, p_event jsonb, p_repeat jsonb)
RETURNS SETOF public.events
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  frequency text := p_repeat->>'frequency';
  time_zone text := p_repeat->>'time_zone';
  interval_weeks integer := COALESCE((p_repeat->>'interval_weeks')::integer, 1);
  weekdays integer[] := ARRAY(SELECT item::integer FROM jsonb_array_elements_text(COALESCE(p_repeat->'weekdays', '[]')) AS item);
  end_date date := (p_repeat->>'end_date')::date;
  occurrence_count integer := (p_repeat->>'occurrence_count')::integer;
  start_time timestamptz := (p_event->>'starts_at')::timestamptz;
  end_time timestamptz := (p_event->>'ends_at')::timestamptz;
  saved public.event_series%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_users
    WHERE organization_id = p_org_id AND user_id = (SELECT auth.uid()) AND access_role IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Officer access required.';
  END IF;

  IF frequency IS NULL OR frequency NOT IN ('weekly', 'monthly', 'annually', 'custom')
    OR NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = time_zone)
    OR start_time IS NULL OR end_time IS NULL OR NOT isfinite(start_time) OR NOT isfinite(end_time)
    OR end_time <= start_time
    OR interval_weeks NOT BETWEEN 1 AND 52
    OR (frequency = 'custom' AND (cardinality(weekdays) = 0 OR cardinality(weekdays) > 7
      OR EXISTS (SELECT 1 FROM unnest(weekdays) AS day WHERE day IS NULL OR day NOT BETWEEN 0 AND 6)))
    OR (frequency <> 'custom' AND (end_date IS NOT NULL OR occurrence_count IS NOT NULL))
    OR (end_date IS NOT NULL AND (NOT isfinite(end_date)
      OR end_date < (start_time AT TIME ZONE time_zone)::date
      OR end_date > (start_time AT TIME ZONE time_zone)::date + 52 * 7 * 60))
    OR occurrence_count NOT BETWEEN 1 AND 60
    OR (end_date IS NOT NULL AND occurrence_count IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid repeat settings.';
  END IF;

  INSERT INTO public.event_series (
    series_id, organization_id, event_name, event_type, description, location,
    starts_at, ends_at, time_zone, frequency, interval_weeks, weekdays, end_date, occurrence_count
  ) VALUES (
    p_series_id, p_org_id, p_event->>'event_name', p_event->>'event_type', p_event->>'description', p_event->>'location',
    start_time, end_time, time_zone, frequency, interval_weeks, weekdays, end_date, occurrence_count
  )
  ON CONFLICT (series_id) DO NOTHING;

  SELECT * INTO saved FROM public.event_series WHERE series_id = p_series_id AND organization_id = p_org_id;
  IF NOT FOUND OR ROW(saved.event_name, saved.event_type, saved.description, saved.location,
      saved.starts_at, saved.ends_at, saved.time_zone, saved.frequency, saved.interval_weeks,
      saved.weekdays, saved.end_date, saved.occurrence_count)
    IS DISTINCT FROM ROW(p_event->>'event_name', p_event->>'event_type', p_event->>'description', p_event->>'location',
      start_time, end_time, time_zone, frequency, interval_weeks, weekdays, end_date, occurrence_count) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'The repeat schedule conflicts with an existing series.';
  END IF;

  IF saved.generated_through IS NULL THEN
    PERFORM public.materialize_event_series(p_series_id);
  END IF;
  RETURN QUERY SELECT e.* FROM public.event_series s
    JOIN public.events e ON e.organization_id = s.organization_id AND e.event_id = s.first_event_id
    WHERE s.series_id = p_series_id AND s.organization_id = p_org_id;
END;
$$;

CREATE FUNCTION public.refresh_recurring_events(p_org_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  series uuid;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_users
    WHERE organization_id = p_org_id AND user_id = (SELECT auth.uid()) AND access_role IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Officer access required.';
  END IF;

  FOR series IN
    SELECT series_id FROM public.event_series
    WHERE organization_id = p_org_id AND end_date IS NULL AND occurrence_count IS NULL
      AND generated_through < ((now() AT TIME ZONE time_zone)::date + interval '1 year')::date
    ORDER BY series_id
  LOOP
    PERFORM public.materialize_event_series(series);
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.materialize_event_series(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_recurring_event(uuid, uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.refresh_recurring_events(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_recurring_event(uuid, uuid, jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_recurring_events(uuid) TO authenticated;

COMMIT;
