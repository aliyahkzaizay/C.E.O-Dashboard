BEGIN;

CREATE TABLE public.finance_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(organization_id),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  start_date date NOT NULL,
  end_date date NOT NULL CHECK (end_date >= start_date),
  limit_cents bigint NOT NULL CHECK (limit_cents BETWEEN 1 AND 999999999),
  plan jsonb NOT NULL CHECK (jsonb_typeof(plan) = 'array'),
  status text NOT NULL CHECK (status IN ('draft', 'active', 'archived')),
  revision integer NOT NULL DEFAULT 1,
  closed_at timestamptz,
  report jsonb
);

CREATE UNIQUE INDEX finance_budgets_one_active ON public.finance_budgets(organization_id) WHERE status = 'active';
CREATE INDEX finance_budgets_org_dates ON public.finance_budgets(organization_id, end_date DESC);
ALTER TABLE public.finance_budgets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_budgets FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.finance_budgets TO authenticated;
CREATE POLICY finance_budget_read ON public.finance_budgets FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.organization_users o
  WHERE o.organization_id = finance_budgets.organization_id AND o.user_id = auth.uid()
    AND o.access_role IN ('owner', 'admin')
));

ALTER TABLE public.finance_transactions
  ADD COLUMN budget_id uuid REFERENCES public.finance_budgets(id),
  ADD COLUMN budget_bucket_id uuid,
  ADD COLUMN budget_item_id uuid;
GRANT INSERT (budget_id, budget_bucket_id, budget_item_id) ON public.finance_transactions TO authenticated;

CREATE FUNCTION public.finance_validate_budget_expense() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_plan jsonb;
  v_items jsonb;
BEGIN
  IF NEW.budget_id IS NULL AND NEW.budget_bucket_id IS NULL AND NEW.budget_item_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.kind <> 'expense' OR NEW.budget_id IS NULL OR NEW.budget_bucket_id IS NULL THEN
    RAISE EXCEPTION 'Select a budget bucket for this expense.' USING ERRCODE = '22023';
  END IF;
  SELECT b.plan INTO v_plan FROM public.finance_budgets b
  WHERE b.id = NEW.budget_id AND b.organization_id = NEW.organization_id
    AND b.status = 'active' AND NEW.transaction_date BETWEEN b.start_date AND b.end_date
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This budget is unavailable for the expense date.' USING ERRCODE = '22023';
  END IF;
  SELECT bucket->'items' INTO v_items FROM jsonb_array_elements(v_plan) program
    CROSS JOIN LATERAL jsonb_array_elements(program->'buckets') bucket
    WHERE bucket->>'id' = NEW.budget_bucket_id::text;
  IF NOT FOUND OR (NEW.budget_item_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_items) item WHERE item->>'id' = NEW.budget_item_id::text
  )) THEN
    RAISE EXCEPTION 'This allocation is unavailable. Refresh the budget and try again.' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER finance_transaction_budget_check
BEFORE INSERT ON public.finance_transactions FOR EACH ROW EXECUTE FUNCTION public.finance_validate_budget_expense();

CREATE FUNCTION public.finance_budget_require_editor(p_org uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- Serialize budget changes and closeout per club.
  PERFORM 1 FROM public.organizations o WHERE o.organization_id = p_org FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.organization_users o
    WHERE o.organization_id = p_org AND o.user_id = auth.uid()
      AND (o.access_role = 'owner' OR (o.access_role = 'admin' AND o.can_edit_finances IS TRUE))) THEN
    RAISE EXCEPTION 'Finance editing permission is required.' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE FUNCTION public.save_finance_budget(
  p_org uuid, p_id uuid, p_revision integer, p_name text, p_start date, p_end date,
  p_limit bigint, p_plan jsonb, p_activate boolean
) RETURNS public.finance_budgets
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_budget public.finance_budgets;
  v_state text := CASE WHEN p_activate THEN 'active' ELSE 'draft' END;
  v_program jsonb;
  v_bucket jsonb;
  v_item jsonb;
  v_total numeric := 0;
  v_id uuid;
  v_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  PERFORM public.finance_budget_require_editor(p_org);
  IF p_start IS NULL OR p_end IS NULL OR p_start > p_end OR p_limit IS NULL
    OR p_limit < 1 OR p_limit > 999999999 OR coalesce(char_length(btrim(p_name)), 0) NOT BETWEEN 1 AND 120
    OR jsonb_typeof(p_plan) IS DISTINCT FROM 'array' OR pg_column_size(p_plan) > 262144 THEN
    RAISE EXCEPTION 'Enter valid fiscal dates, a budget name, and a positive spending limit.' USING ERRCODE = '22023';
  END IF;

  FOR v_program IN SELECT value FROM jsonb_array_elements(p_plan) LOOP
    IF coalesce(char_length(btrim(v_program->>'name')), 0) NOT BETWEEN 1 AND 120
      OR jsonb_typeof(v_program->'buckets') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Name each program and its allocations.' USING ERRCODE = '22023';
    END IF;
    FOR v_bucket IN SELECT value FROM jsonb_array_elements(v_program->'buckets') LOOP
      v_id := (v_bucket->>'id')::uuid;
      IF v_id IS NULL OR v_id = ANY(v_ids) OR coalesce(char_length(btrim(v_bucket->>'name')), 0) NOT BETWEEN 1 AND 120
        OR jsonb_typeof(v_bucket->'items') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Every bucket needs a name and unique ID.' USING ERRCODE = '22023';
      END IF;
      v_ids := array_append(v_ids, v_id);
      FOR v_item IN SELECT value FROM jsonb_array_elements(v_bucket->'items') LOOP
        v_id := (v_item->>'id')::uuid;
        IF v_id IS NULL OR v_id = ANY(v_ids) OR coalesce(char_length(btrim(v_item->>'name')), 0) NOT BETWEEN 1 AND 120
          OR coalesce(v_item->>'quantity','') !~ '^[1-9][0-9]{0,5}$'
          OR coalesce(v_item->>'unit_cents','') !~ '^[0-9]{1,9}$' THEN
          RAISE EXCEPTION 'Enter a description, positive quantity, and valid unit cost for each item.' USING ERRCODE = '22023';
        END IF;
        v_ids := array_append(v_ids, v_id);
        v_total := v_total + (v_item->>'quantity')::numeric * (v_item->>'unit_cents')::numeric;
      END LOOP;
    END LOOP;
  END LOOP;
  IF v_total > p_limit THEN
    RAISE EXCEPTION 'Planned allocations exceed the spending limit.' USING ERRCODE = '22023';
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT * INTO v_budget FROM public.finance_budgets b
    WHERE b.id = p_id AND b.organization_id = p_org FOR UPDATE;
    IF NOT FOUND OR v_budget.status = 'archived' OR v_budget.revision IS DISTINCT FROM p_revision THEN
      RAISE EXCEPTION 'This budget changed or is unavailable. Refresh before saving.' USING ERRCODE = '22023';
    END IF;
    IF v_budget.status = 'active' THEN v_state := 'active'; END IF;
    IF EXISTS (
      SELECT 1 FROM public.finance_transactions t
      WHERE t.budget_id = p_id AND (
        t.transaction_date NOT BETWEEN p_start AND p_end OR NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(p_plan) program
          CROSS JOIN LATERAL jsonb_array_elements(program->'buckets') bucket
          WHERE bucket->>'id' = t.budget_bucket_id::text AND (
            t.budget_item_id IS NULL OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(bucket->'items') item WHERE item->>'id' = t.budget_item_id::text
            )
          )
        )
      )
    ) THEN
      RAISE EXCEPTION 'Keep dates and allocations used by recorded expenses.' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF v_state = 'active' AND EXISTS (
    SELECT 1 FROM public.finance_budgets b WHERE b.organization_id = p_org AND b.id IS DISTINCT FROM p_id
    AND (b.status = 'active' OR (b.status = 'archived' AND daterange(b.start_date, b.end_date, '[]') && daterange(p_start, p_end, '[]')))
  ) THEN
    RAISE EXCEPTION 'Close the active budget and use dates outside archived periods.' USING ERRCODE = '22023';
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.finance_budgets(organization_id,name,start_date,end_date,limit_cents,plan,status)
    VALUES(p_org,btrim(p_name),p_start,p_end,p_limit,p_plan,v_state) RETURNING * INTO v_budget;
  ELSE
    UPDATE public.finance_budgets SET name=btrim(p_name),start_date=p_start,end_date=p_end,
      limit_cents=p_limit,plan=p_plan,status=v_state,revision=revision+1
    WHERE id=p_id AND organization_id=p_org RETURNING * INTO v_budget;
  END IF;
  RETURN v_budget;
END;
$$;

CREATE FUNCTION public.close_finance_budget(p_org uuid, p_id uuid, p_revision integer)
RETURNS public.finance_budgets
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_budget public.finance_budgets;
BEGIN
  PERFORM public.finance_budget_require_editor(p_org);
  SELECT * INTO v_budget FROM public.finance_budgets b
  WHERE b.organization_id=p_org AND b.id=p_id FOR UPDATE;
  IF NOT FOUND OR v_budget.status <> 'active' OR v_budget.revision IS DISTINCT FROM p_revision THEN
    RAISE EXCEPTION 'This budget changed or is unavailable. Refresh before closing.' USING ERRCODE = '22023';
  END IF;
  IF v_budget.end_date >= CURRENT_DATE THEN
    RAISE EXCEPTION 'Close the budget after the fiscal year ends.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.finance_budgets b SET status='archived', closed_at=clock_timestamp(), revision=revision+1,
    report=jsonb_build_object(
      'expenses', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'cents', t.amount_cents, 'bucket', CASE WHEN t.budget_id=p_id THEN t.budget_bucket_id END,
        'item', CASE WHEN t.budget_id=p_id THEN t.budget_item_id END))
        FROM public.finance_transactions t WHERE t.organization_id=p_org AND t.kind='expense'
          AND t.voided_at IS NULL AND t.transaction_date BETWEEN b.start_date AND b.end_date), '[]'::jsonb),
      'members', COALESCE((SELECT jsonb_agg(m.name ORDER BY lower(m.name),m.member_id)
        FROM public.members m WHERE m.organization_id=p_org AND m.archived_at IS NULL), '[]'::jsonb),
      'officers', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'name', coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''),'Name unavailable'),
          'role', coalesce(r.club_role, CASE WHEN o.access_role='owner' THEN 'Owner' ELSE 'Officer' END))
          ORDER BY o.access_role<>'owner',o.user_id)
        FROM public.organization_users o JOIN auth.users u ON u.id=o.user_id
        LEFT JOIN public.organization_officer_roles r ON r.organization_id=o.organization_id AND r.user_id=o.user_id
        WHERE o.organization_id=p_org AND o.access_role IN ('owner','admin')), '[]'::jsonb),
      'closed_by', (SELECT nullif(trim(u.raw_user_meta_data->>'full_name'),'') FROM auth.users u WHERE u.id=auth.uid()))
  WHERE b.id=p_id AND b.organization_id=p_org RETURNING * INTO v_budget;
  RETURN v_budget;
END;
$$;

REVOKE ALL ON FUNCTION public.finance_validate_budget_expense(), public.finance_budget_require_editor(uuid),
  public.save_finance_budget(uuid,uuid,integer,text,date,date,bigint,jsonb,boolean),
  public.close_finance_budget(uuid,uuid,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_finance_budget(uuid,uuid,integer,text,date,date,bigint,jsonb,boolean),
  public.close_finance_budget(uuid,uuid,integer) TO authenticated;

COMMIT;
