CREATE FUNCTION public.correct_finance_transaction(p_org uuid, p_id uuid, p_changes jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  original public.finance_transactions;
  changes public.finance_transactions;
  replacement public.finance_transactions;
BEGIN
  PERFORM public.finance_budget_require_editor(p_org);

  SELECT * INTO original FROM public.finance_transactions
  WHERE organization_id = p_org AND transaction_id = p_id AND voided_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This transaction has changed. Refresh Finance before retrying.' USING ERRCODE = '22023';
  END IF;

  changes := jsonb_populate_record(NULL::public.finance_transactions, p_changes);
  IF original.kind = 'expense' AND EXISTS (
    SELECT 1 FROM public.finance_budgets b
    WHERE b.organization_id = p_org AND b.status = 'archived'
    AND (original.transaction_date BETWEEN b.start_date AND b.end_date
      OR changes.transaction_date BETWEEN b.start_date AND b.end_date)
  ) THEN
    RAISE EXCEPTION 'Expenses in a closed fiscal year cannot be edited.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.finance_transactions (
    organization_id, kind, amount_cents, transaction_date, description, category,
    event_id, related_kind, related_label, budget_id, budget_bucket_id, budget_item_id
  ) VALUES (
    p_org, original.kind, changes.amount_cents, changes.transaction_date,
    btrim(changes.description), btrim(changes.category), changes.event_id,
    changes.related_kind, changes.related_label, changes.budget_id,
    changes.budget_bucket_id, changes.budget_item_id
  ) RETURNING * INTO replacement;

  UPDATE public.finance_transactions
  SET void_reason = 'Replaced by an edit'
  WHERE transaction_id = p_id AND organization_id = p_org
  RETURNING * INTO original;

  RETURN jsonb_build_object('original', to_jsonb(original), 'replacement', to_jsonb(replacement));
END;
$$;

REVOKE ALL ON FUNCTION public.correct_finance_transaction(uuid, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.correct_finance_transaction(uuid, uuid, jsonb) TO authenticated;
