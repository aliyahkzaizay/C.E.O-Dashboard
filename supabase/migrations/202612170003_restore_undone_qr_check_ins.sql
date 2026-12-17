BEGIN;

-- Reuse an undone attendance row when a member checks in again through an open QR link.
CREATE OR REPLACE FUNCTION public.submit_public_check_in(p_token text, p_identifier text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  event public.events%ROWTYPE;
  matching text;
  identifier text := btrim(p_identifier);
  matched_member uuid;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$' THEN
    RETURN 'not_found';
  END IF;
  IF identifier IS NULL OR char_length(identifier) NOT BETWEEN 1 AND 254 THEN
    RETURN 'invalid_identifier';
  END IF;

  -- Hold a shared row lock until commit so close/finalize cannot race a submission.
  SELECT e.* INTO event FROM public.events AS e
  WHERE e.check_in_token = p_token
  FOR SHARE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF NOT event.check_in_open OR event.status <> 'scheduled'
     OR event.archived_at IS NOT NULL OR event.attendance_finalized_at IS NOT NULL THEN
    RETURN 'closed';
  END IF;

  SELECT o.matching_method INTO matching FROM public.organizations AS o
  WHERE o.organization_id = event.organization_id
  FOR SHARE;

  SELECT m.member_id INTO matched_member FROM public.members AS m
  WHERE m.organization_id = event.organization_id
    AND m.archived_at IS NULL
    AND ((matching = 'email' AND m.email = lower(identifier))
      OR (matching = 'external_id' AND m.external_member_id = identifier))
  FOR SHARE;

  IF matched_member IS NOT NULL THEN
    INSERT INTO public.attendance (organization_id, event_id, member_id)
    VALUES (event.organization_id, event.event_id, matched_member)
    -- Restore only an undone check-in. Active duplicates keep their original time and method.
    ON CONFLICT (organization_id, event_id, member_id) DO UPDATE
    SET voided_at = NULL,
        voided_by = NULL,
        void_reason = NULL,
        check_in_time = clock_timestamp(),
        recorded_at = clock_timestamp(),
        check_in_method = 'public',
        recorded_by = NULL
    WHERE attendance.voided_at IS NOT NULL;
  END IF;

  -- A match, a duplicate, and a miss intentionally have the same public result.
  RETURN 'received';
END;
$$;

COMMIT;
