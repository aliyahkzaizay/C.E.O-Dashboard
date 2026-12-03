BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('club-profile-photos', 'club-profile-photos', false, 5242880,
        ARRAY['image/png', 'image/jpeg', 'image/webp']);

-- One photo per club. Check actual membership rather than trusting the object path.
CREATE FUNCTION public.can_access_club_photo(p_path text, p_owner_only boolean)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organization_users AS officer
    WHERE officer.user_id = auth.uid()
      AND officer.organization_id::text || '/photo' = p_path
      AND officer.access_role IN ('owner', 'admin')
      AND (NOT p_owner_only OR officer.access_role = 'owner')
  );
$$;

REVOKE ALL ON FUNCTION public.can_access_club_photo(text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_club_photo(text, boolean) TO authenticated;

CREATE POLICY "Club officers can read their club photo" ON storage.objects
FOR SELECT TO authenticated USING (
  bucket_id = 'club-profile-photos' AND public.can_access_club_photo(name, false)
);

CREATE POLICY "Club owners can upload their club photo" ON storage.objects
FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'club-profile-photos' AND public.can_access_club_photo(name, true)
);

CREATE POLICY "Club owners can replace their club photo" ON storage.objects
FOR UPDATE TO authenticated USING (
  bucket_id = 'club-profile-photos' AND public.can_access_club_photo(name, true)
) WITH CHECK (
  bucket_id = 'club-profile-photos' AND public.can_access_club_photo(name, true)
);

CREATE POLICY "Club owners can remove their club photo" ON storage.objects
FOR DELETE TO authenticated USING (
  bucket_id = 'club-profile-photos' AND public.can_access_club_photo(name, true)
);

COMMIT;
