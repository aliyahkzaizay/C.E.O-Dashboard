BEGIN;

ALTER TABLE public.attendance
  ALTER COLUMN member_id DROP NOT NULL,
  ADD COLUMN guest_name text,
  ADD COLUMN recorded_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  ADD COLUMN check_in_method text NOT NULL DEFAULT 'public',
  ADD CONSTRAINT attendance_method_valid CHECK (check_in_method IN ('public', 'officer')),
  ADD CONSTRAINT attendance_identity_valid CHECK (
    (member_id IS NOT NULL AND guest_name IS NULL)
    OR (member_id IS NULL AND guest_name IS NOT NULL
        AND char_length(btrim(guest_name)) BETWEEN 1 AND 254 AND check_in_method = 'officer')
  );

CREATE FUNCTION public.manage_officer_attendance(
  p_organization_id uuid, p_event_id uuid, p_action text, p_id uuid, p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  officer_id uuid := auth.uid();
  selected_event public.events%ROWTYPE;
  roster_id uuid;
  attendee_name text := btrim(p_details->>'name');
  attendee_email text := nullif(btrim(p_details->>'email'), '');
BEGIN
  -- Serialize against QR check-ins and other corrections for this event.
  SELECT e.* INTO selected_event FROM public.events AS e
  WHERE e.organization_id = p_organization_id AND e.event_id = p_event_id
  FOR UPDATE;

  IF NOT FOUND OR officer_id IS NULL THEN
    RAISE EXCEPTION 'You cannot manage attendance for this event.' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.organization_users AS officer
  WHERE officer.organization_id = p_organization_id AND officer.user_id = officer_id
    AND officer.access_role IN ('owner', 'admin')
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'You cannot manage attendance for this event.' USING ERRCODE = '42501';
  END IF;

  IF p_id IS NULL OR p_action IS NULL OR p_action NOT IN ('mark', 'guest', 'new_member', 'undo') THEN
    RAISE EXCEPTION 'Invalid attendance action.' USING ERRCODE = '22023';
  END IF;

  IF p_action = 'undo' THEN
    UPDATE public.attendance
    SET voided_at = clock_timestamp(), voided_by = officer_id, void_reason = 'Officer undid check-in'
    WHERE organization_id = p_organization_id AND event_id = p_event_id
      AND attendance_id = p_id AND voided_at IS NULL
      AND check_in_time = (p_details->>'check_in_time')::timestamptz;
    RETURN;
  END IF;

  IF p_action IN ('guest', 'new_member') THEN
    -- Repeat submissions use the original attendance ID, even after an undo.
    IF EXISTS (SELECT 1 FROM public.attendance
               WHERE attendance_id = p_id AND organization_id = p_organization_id AND event_id = p_event_id) THEN
      RETURN;
    END IF;
    IF attendee_name IS NULL OR char_length(attendee_name) NOT BETWEEN 1 AND 254 THEN
      RAISE EXCEPTION 'Enter a name between 1 and 254 characters.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p_action = 'guest' THEN
    INSERT INTO public.attendance (attendance_id, organization_id, event_id, guest_name, check_in_method, recorded_by)
    VALUES (p_id, p_organization_id, p_event_id, attendee_name, 'officer', officer_id);
  ELSIF p_action = 'new_member' THEN
    IF attendee_email IS NOT NULL AND
       (char_length(attendee_email) > 254 OR attendee_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') THEN
      RAISE EXCEPTION 'Enter a valid email address.' USING ERRCODE = '22023';
    END IF;
    BEGIN
      INSERT INTO public.members (organization_id, name, email, external_member_id, date_joined, class_year)
      VALUES (p_organization_id, attendee_name, attendee_email, p_details->>'external_member_id',
              nullif(p_details->>'date_joined', '')::date, p_details->>'class_year')
      RETURNING member_id INTO roster_id;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'This email or member ID is already on the club roster. Find the existing member to mark them present.'
        USING ERRCODE = '23505';
    END;
    INSERT INTO public.attendance (attendance_id, organization_id, event_id, member_id, check_in_method, recorded_by)
    VALUES (p_id, p_organization_id, p_event_id, roster_id, 'officer', officer_id);
  ELSE
    PERFORM 1 FROM public.members
    WHERE organization_id = p_organization_id AND member_id = p_id AND archived_at IS NULL
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'This member is no longer on the active roster.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.attendance (organization_id, event_id, member_id, check_in_method, recorded_by)
    VALUES (p_organization_id, p_event_id, p_id, 'officer', officer_id)
    ON CONFLICT (organization_id, event_id, member_id) DO UPDATE
    SET voided_at = NULL, voided_by = NULL, void_reason = NULL,
        check_in_time = clock_timestamp(), recorded_at = clock_timestamp(),
        check_in_method = 'officer', recorded_by = officer_id
    WHERE attendance.voided_at IS NOT NULL;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.manage_officer_attendance(uuid, uuid, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manage_officer_attendance(uuid, uuid, text, uuid, jsonb) TO authenticated;

COMMIT;
