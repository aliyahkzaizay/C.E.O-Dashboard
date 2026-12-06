BEGIN;

ALTER TABLE public.organizations
  ADD COLUMN engagement_threshold integer CHECK (engagement_threshold BETWEEN 1 AND 100);

GRANT SELECT (engagement_threshold) ON public.organizations TO authenticated;

CREATE FUNCTION public.set_club_engagement_threshold(p_organization_id uuid, p_threshold integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.organizations
  WHERE organization_id = p_organization_id FOR UPDATE;

  PERFORM 1 FROM public.organization_users
  WHERE organization_id = p_organization_id AND user_id = auth.uid() AND access_role = 'owner'
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the club owner can set the engagement threshold.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.organizations SET engagement_threshold = p_threshold
  WHERE organization_id = p_organization_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_club_engagement_threshold(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_club_engagement_threshold(uuid, integer) TO authenticated;

COMMIT;
