BEGIN;

CREATE TABLE public.organization_officer_roles (
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL,
  club_role text CHECK (char_length(btrim(club_role)) BETWEEN 1 AND 80),
  PRIMARY KEY (organization_id, user_id),
  FOREIGN KEY (organization_id, user_id)
    REFERENCES public.organization_users (organization_id, user_id) ON DELETE CASCADE
);

ALTER TABLE public.organization_officer_roles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.organization_officer_roles FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.list_organization_officers(p_organization_id uuid)
RETURNS TABLE (user_id uuid, full_name text, club_role text, access_role text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY
  SELECT officer.user_id,
         nullif(btrim(account.raw_user_meta_data->>'full_name'), ''),
         title.club_role,
         officer.access_role::text
  FROM public.organization_users AS officer
  JOIN auth.users AS account ON account.id = officer.user_id
  LEFT JOIN public.organization_officer_roles AS title
    ON title.organization_id = officer.organization_id AND title.user_id = officer.user_id
  WHERE officer.organization_id = p_organization_id
    AND EXISTS (
      SELECT 1 FROM public.organization_users AS viewer
      WHERE viewer.organization_id = p_organization_id
        AND viewer.user_id = auth.uid()
        AND viewer.access_role IN ('owner', 'admin')
    )
  ORDER BY officer.access_role <> 'owner',
           lower(coalesce(account.raw_user_meta_data->>'full_name', '')),
           officer.user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team unavailable or you do not have permission.' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE FUNCTION public.set_organization_officer_role(
  p_organization_id uuid, p_user_id uuid, p_club_role text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.organization_officer_roles (organization_id, user_id, club_role)
  SELECT officer.organization_id, officer.user_id, nullif(btrim(p_club_role), '')
  FROM public.organization_users AS officer
  WHERE officer.organization_id = p_organization_id
    AND officer.user_id = p_user_id
    AND EXISTS (
      SELECT 1 FROM public.organization_users AS actor
      WHERE actor.organization_id = p_organization_id
        AND actor.user_id = auth.uid()
        AND actor.access_role = 'owner'
    )
  ON CONFLICT (organization_id, user_id)
  DO UPDATE SET club_role = EXCLUDED.club_role;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Officer unavailable or you do not have permission.' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.list_organization_officers(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_organization_officer_role(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_organization_officers(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_organization_officer_role(uuid, uuid, text) TO authenticated;

COMMIT;
