-- Atomic server-side completion for Stock Audits (replaces N sequential HTTP PATCHes)
CREATE OR REPLACE FUNCTION public.complete_inventory_audit(
  p_inventory_id uuid,
  p_propose_write_off boolean DEFAULT true,
  p_reconcile_surpluses boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status public.inventory_status;
  v_write_off_count integer := 0;
  v_surplus_count integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_any_role(auth.uid(), ARRAY['admin', 'director', 'warehouse']::public.app_role[]) THEN
    RAISE EXCEPTION 'Nemate dozvolu za zaključivanje popisa.';
  END IF;

  SELECT status INTO v_status
  FROM public.inventories
  WHERE id = p_inventory_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Popis nije pronađen.';
  END IF;

  IF v_status <> 'open' THEN
    RAISE EXCEPTION 'Samo aktivan popis može biti zaključen.';
  END IF;

  IF p_propose_write_off THEN
    WITH updated AS (
      UPDATE public.inventory_lines il
      SET note = CASE
        WHEN il.note IS NOT NULL AND btrim(il.note) <> '' THEN
          il.note || ' · Predlog za otpis / rashodovanje (manjak: ' ||
          trim(trailing '.' FROM trim(trailing '0' FROM round(il.expected_qty - COALESCE(il.counted_qty, 0), 3)::text)) ||
          ' ' || COALESCE(NULLIF(btrim(a.unit), ''), 'kom') || ')'
        ELSE
          'Predlog za otpis / rashodovanje (manjak: ' ||
          trim(trailing '.' FROM trim(trailing '0' FROM round(il.expected_qty - COALESCE(il.counted_qty, 0), 3)::text)) ||
          ' ' || COALESCE(NULLIF(btrim(a.unit), ''), 'kom') || ')'
      END
      FROM public.assets a
      WHERE il.inventory_id = p_inventory_id
        AND a.id = il.asset_id
        AND COALESCE(il.counted_qty, 0) < il.expected_qty
        AND a.status NOT IN ('at_event', 'in_transit', 'reserved', 'in_service')
        AND COALESCE(lower(il.note), '') NOT LIKE '%otpis%'
        AND COALESCE(lower(il.note), '') NOT LIKE '%rashod%'
      RETURNING il.id
    )
    SELECT count(*) INTO v_write_off_count FROM updated;
  END IF;

  IF p_reconcile_surpluses THEN
    WITH updated_assets AS (
      UPDATE public.assets a
      SET quantity = GREATEST(0, COALESCE(il.counted_qty, 0))
      FROM public.inventory_lines il
      WHERE il.inventory_id = p_inventory_id
        AND il.asset_id = a.id
        AND COALESCE(il.counted_qty, 0) > il.expected_qty
      RETURNING a.id
    )
    SELECT count(*) INTO v_surplus_count FROM updated_assets;
  END IF;

  UPDATE public.inventories
  SET status = 'completed',
      completed_at = now()
  WHERE id = p_inventory_id;

  RETURN jsonb_build_object(
    'status', 'completed',
    'write_off_annotated', v_write_off_count,
    'surpluses_reconciled', v_surplus_count
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.complete_inventory_audit(uuid, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_inventory_audit(uuid, boolean, boolean) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
