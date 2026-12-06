BEGIN;

-- These token-scoped functions never return identifiers, matches, or attendance rows.
CREATE FUNCTION public.get_public_check_in(p_token text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'display_name', e.event_name,
    'identifier_label', CASE WHEN o.matching_method = 'email' THEN 'Email' ELSE o.member_identifier_label END,
    'is_open', e.check_in_open AND e.status = 'scheduled'
      AND e.archived_at IS NULL AND e.attendance_finalized_at IS NULL
  )
  FROM public.events AS e
  JOIN public.organizations AS o ON o.organization_id = e.organization_id
  WHERE e.check_in_token = p_token AND p_token ~ '^[A-Za-z0-9_-]{43}$';
$$;

CREATE FUNCTION public.submit_public_check_in(p_token text, p_identifier text)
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
    ON CONFLICT (organization_id, event_id, member_id) DO NOTHING;
  END IF;

  -- A match, a duplicate, and a miss intentionally have the same public result.
  RETURN 'received';
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_check_in(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_public_check_in(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_check_in(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_public_check_in(text, text) TO anon, authenticated;

COMMIT;
