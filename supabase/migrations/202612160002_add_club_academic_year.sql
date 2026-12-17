BEGIN;

ALTER TABLE public.organizations
  ADD COLUMN academic_year_start integer CHECK (academic_year_start BETWEEN 2000 AND 2099);

GRANT SELECT (academic_year_start) ON public.organizations TO authenticated;

CREATE FUNCTION public.set_club_academic_year(p_organization_id uuid, p_start_year integer)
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
    RAISE EXCEPTION 'Only the club owner can set the academic year.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.organizations SET academic_year_start = p_start_year
  WHERE organization_id = p_organization_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_club_academic_year(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_club_academic_year(uuid, integer) TO authenticated;

COMMIT;
