BEGIN;

-- Existing foreign keys block deletion when attendance or finance records reference an event.
GRANT DELETE ON TABLE public.events TO authenticated;

CREATE POLICY events_delete_unused_officers ON public.events
FOR DELETE TO authenticated
USING (
  NOT check_in_open
  AND attendance_finalized_at IS NULL
  AND EXISTS (
    SELECT 1 FROM public.organization_users AS officer
    WHERE officer.organization_id = events.organization_id
      AND officer.user_id = (SELECT auth.uid())
      AND officer.access_role IN ('owner', 'admin')
  )
);

COMMIT;
