BEGIN;

CREATE TABLE public.attendance (
  attendance_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  event_id uuid NOT NULL,
  member_id uuid NOT NULL,
  check_in_time timestamptz NOT NULL DEFAULT now(),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid REFERENCES auth.users (id),
  void_reason text CHECK (char_length(btrim(void_reason)) BETWEEN 1 AND 1000),

  CONSTRAINT attendance_one_per_member_event
    UNIQUE (organization_id, event_id, member_id),
  CONSTRAINT attendance_event_same_club
    FOREIGN KEY (organization_id, event_id) REFERENCES public.events (organization_id, event_id),
  CONSTRAINT attendance_member_same_club
    FOREIGN KEY (organization_id, member_id) REFERENCES public.members (organization_id, member_id),
  CONSTRAINT attendance_void_audit_complete CHECK (
    (voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL)
    OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND void_reason IS NOT NULL)
  )
);

CREATE INDEX attendance_member_history_idx
  ON public.attendance (organization_id, member_id, check_in_time DESC);

ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attendance FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attendance TO authenticated;

CREATE POLICY attendance_select_officers ON public.attendance
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.organization_users AS officer
    WHERE officer.organization_id = attendance.organization_id
      AND officer.user_id = (SELECT auth.uid())
      AND officer.access_role IN ('owner', 'admin')
  )
);

COMMIT;
