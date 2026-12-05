BEGIN;

CREATE OR REPLACE FUNCTION public.list_my_pending_invitations()
RETURNS TABLE (
  invitation_id uuid,
  organization_id uuid,
  organization_name text,
  inviter_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT i.invitation_id, o.organization_id, o.organization_name::text,
         nullif(btrim(sender.raw_user_meta_data->>'full_name'), '')
  FROM auth.users AS recipient
  JOIN public.organization_invitations AS i ON i.invited_email = lower(btrim(recipient.email))
  JOIN public.organizations AS o ON o.organization_id = i.organization_id
  JOIN auth.users AS sender ON sender.id = i.invited_by
  WHERE recipient.id = auth.uid()
    AND recipient.email_confirmed_at IS NOT NULL
    AND i.accepted_at IS NULL
    AND i.revoked_at IS NULL
    AND i.expires_at > now()
    AND EXISTS (
      SELECT 1 FROM public.organization_users AS officer
      WHERE officer.organization_id = i.organization_id
        AND officer.user_id = i.invited_by AND officer.access_role = 'owner'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.organization_users AS member
      WHERE member.organization_id = i.organization_id AND member.user_id = recipient.id
    )
  ORDER BY i.created_at DESC, i.invitation_id DESC;
$$;

CREATE OR REPLACE FUNCTION public.accept_my_pending_invitation(p_invitation_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  recipient_id uuid := auth.uid();
  recipient_email text;
  invitation public.organization_invitations%ROWTYPE;
BEGIN
  SELECT lower(btrim(email)) INTO recipient_email
  FROM auth.users
  WHERE id = recipient_id AND email_confirmed_at IS NOT NULL
  FOR SHARE;

  SELECT i.* INTO invitation
  FROM public.organization_invitations AS i
  WHERE i.invitation_id = p_invitation_id AND i.invited_email = recipient_email
  FOR UPDATE;
  IF NOT FOUND OR invitation.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'This invitation is unavailable.' USING ERRCODE = '22023';
  END IF;

  IF invitation.accepted_by = recipient_id AND EXISTS (
    SELECT 1 FROM public.organization_users
    WHERE organization_id = invitation.organization_id AND user_id = recipient_id
  ) THEN
    RETURN invitation.organization_id;
  END IF;

  IF invitation.accepted_at IS NOT NULL OR invitation.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'This invitation is unavailable.' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.organization_users AS officer
  WHERE officer.organization_id = invitation.organization_id
    AND officer.user_id = invitation.invited_by
    AND officer.access_role = 'owner'
  FOR SHARE;

  IF NOT FOUND OR invitation.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'This invitation is unavailable.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.organization_users (organization_id, user_id, access_role, can_edit_finances)
  VALUES (invitation.organization_id, recipient_id, 'admin', false)
  ON CONFLICT (organization_id, user_id) DO NOTHING;

  UPDATE public.organization_invitations
  SET accepted_by = recipient_id, accepted_at = clock_timestamp()
  WHERE invitation_id = p_invitation_id;

  RETURN invitation.organization_id;
END;
$$;

COMMIT;
