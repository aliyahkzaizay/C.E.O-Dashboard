BEGIN;

CREATE OR REPLACE FUNCTION public.accept_organization_invitation(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_email text;
  v_invitation public.organization_invitations%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'You must sign in first.';
  END IF;

  SELECT lower(btrim(account.email)) INTO v_email
  FROM auth.users AS account
  WHERE account.id = v_user_id
    AND account.email_confirmed_at IS NOT NULL
  FOR SHARE;

  IF v_email IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Confirm your account email before accepting an invitation.';
  END IF;

  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'This invitation is invalid or no longer available.';
  END IF;

  SELECT invitation.* INTO v_invitation
  FROM public.organization_invitations AS invitation
  WHERE invitation.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This invitation is invalid or no longer available.';
  END IF;

  IF v_invitation.accepted_at IS NOT NULL
     OR v_invitation.revoked_at IS NOT NULL
     OR v_invitation.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'This invitation is invalid or no longer available.';
  END IF;

  IF v_invitation.invited_email <> v_email THEN
    RAISE EXCEPTION 'Sign in with the email address this invitation was sent to.';
  END IF;

  PERFORM 1 FROM public.organization_users AS officer
  WHERE officer.organization_id = v_invitation.organization_id
    AND officer.user_id = v_invitation.invited_by
    AND officer.access_role = 'owner'
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This invitation is no longer available. Ask the owner for a new one.';
  END IF;

  IF v_invitation.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'This invitation has expired. Ask the owner for a new one.';
  END IF;

  INSERT INTO public.organization_users (
    organization_id, user_id, access_role, can_edit_finances
  ) VALUES (
    v_invitation.organization_id, v_user_id, 'admin', false
  )
  ON CONFLICT (organization_id, user_id) DO NOTHING;

  UPDATE public.organization_invitations
  SET accepted_at = clock_timestamp(), accepted_by = v_user_id
  WHERE invitation_id = v_invitation.invitation_id;

  RETURN v_invitation.organization_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.accept_organization_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_organization_invitation(text) TO authenticated;

COMMIT;
