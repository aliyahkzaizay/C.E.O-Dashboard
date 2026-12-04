CREATE FUNCTION public.manage_organization_officer(
  p_organization_id uuid,
  p_user_id uuid,
  p_action text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id uuid := auth.uid();
BEGIN
  PERFORM 1 FROM public.organizations WHERE organization_id = p_organization_id FOR UPDATE;
  PERFORM 1 FROM public.organization_users
    WHERE organization_id = p_organization_id AND user_id = actor_id AND access_role = 'owner'
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the club owner can manage officer access.' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.organization_users
    WHERE organization_id = p_organization_id AND user_id = p_user_id AND access_role = 'admin'
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Choose an existing club officer.' USING ERRCODE = '22023';
  END IF;

  CASE p_action
    WHEN 'transfer' THEN
      UPDATE public.organization_users SET access_role = 'admin'
        WHERE organization_id = p_organization_id AND user_id = actor_id;
      UPDATE public.organization_users SET access_role = 'owner'
        WHERE organization_id = p_organization_id AND user_id = p_user_id;
    WHEN 'remove' THEN
      DELETE FROM public.organization_users
        WHERE organization_id = p_organization_id AND user_id = p_user_id;
    ELSE
      RAISE EXCEPTION 'Invalid officer access action.' USING ERRCODE = '22023';
  END CASE;
END;
$$;

REVOKE ALL ON FUNCTION public.manage_organization_officer(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.manage_organization_officer(uuid, uuid, text) TO authenticated;
