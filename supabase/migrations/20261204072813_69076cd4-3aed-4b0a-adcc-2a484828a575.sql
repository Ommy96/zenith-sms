ALTER TABLE public.fee_items ADD COLUMN IF NOT EXISTS is_system_reserved boolean NOT NULL DEFAULT false;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS is_opening_balance boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS invoices_opening_balance_idx ON public.invoices (tenant_id, student_id) WHERE is_opening_balance;

-- Seed the reserved item for every existing school.
INSERT INTO public.fee_items (tenant_id, code, name, category, is_system_reserved, is_active)
SELECT t.id, 'opening_balance', 'Opening Balance (Brought Forward)', 'other', true, true
FROM public.tenants t
ON CONFLICT (tenant_id, code) DO UPDATE SET is_system_reserved = true;

-- Only super admins (or trusted server code) may change reserved fee items.
CREATE OR REPLACE FUNCTION public._tg_fee_item_reserved_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL
     OR COALESCE(current_setting('zenith.reserved_fee_item_write', true), '') = '1'
     OR public.is_super_admin() THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_system_reserved THEN
      RAISE EXCEPTION 'Opening Balance is a system fee item and cannot be deleted. Only a Zenith super admin can change it.' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.is_system_reserved THEN
    RAISE EXCEPTION 'Opening Balance is a system fee item and cannot be edited. Only a Zenith super admin can change it.' USING ERRCODE = '42501';
  END IF;
  IF NEW.is_system_reserved THEN
    RAISE EXCEPTION 'Only a Zenith super admin can create system fee items.' USING ERRCODE = '42501';
  END IF;
  IF lower(NEW.code) = 'opening_balance' THEN
    RAISE EXCEPTION 'The code opening_balance is reserved for the system Opening Balance fee item.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_fee_items_reserved_guard ON public.fee_items;
CREATE TRIGGER trg_fee_items_reserved_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.fee_items
FOR EACH ROW EXECUTE FUNCTION public._tg_fee_item_reserved_guard();

-- Returns the school's reserved Opening Balance item, creating it if missing.
CREATE OR REPLACE FUNCTION public._ensure_opening_balance_item(p_tenant_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_id uuid;
BEGIN
  SELECT id INTO v_id FROM public.fee_items
   WHERE tenant_id = p_tenant_id AND code = 'opening_balance' AND is_system_reserved;
  IF v_id IS NULL THEN
    PERFORM set_config('zenith.reserved_fee_item_write', '1', true);
    INSERT INTO public.fee_items (tenant_id, code, name, category, is_system_reserved, is_active)
    VALUES (p_tenant_id, 'opening_balance', 'Opening Balance (Brought Forward)', 'other', true, true)
    ON CONFLICT (tenant_id, code) DO UPDATE SET is_system_reserved = true
    RETURNING id INTO v_id;
    PERFORM set_config('zenith.reserved_fee_item_write', '', true);
  END IF;
  RETURN v_id;
END $$;
REVOKE EXECUTE ON FUNCTION public._ensure_opening_balance_item(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._ensure_opening_balance_item(uuid) TO service_role;

-- New schools get the reserved item; never blocks school creation.
CREATE OR REPLACE FUNCTION public._tg_tenant_opening_balance_item()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  BEGIN
    PERFORM public._ensure_opening_balance_item(NEW.id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'opening balance item not seeded for tenant %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS tenants_opening_balance_item ON public.tenants;
CREATE TRIGGER tenants_opening_balance_item AFTER INSERT ON public.tenants
FOR EACH ROW EXECUTE FUNCTION public._tg_tenant_opening_balance_item();

-- Creates one brought-forward invoice per row, all or nothing.
CREATE OR REPLACE FUNCTION public.create_opening_balances(p_tenant_id uuid, p_rows jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_item uuid; v_year uuid; v_cur text; r jsonb; v_student uuid; v_adm text;
  v_amount numeric; v_date date; v_notes text; v_inv uuid; n integer := 0;
  v_today date := (now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  IF NOT (public.is_super_admin()
          OR (public.is_tenant_member(p_tenant_id) AND public.user_has_permission(p_tenant_id, 'tenant.settings.edit'))) THEN
    RAISE EXCEPTION 'You do not have permission to enter opening balances.' USING ERRCODE = '42501';
  END IF;
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) = 0 THEN
    RAISE EXCEPTION 'No opening balances to save.';
  END IF;
  IF jsonb_array_length(p_rows) > 2000 THEN
    RAISE EXCEPTION 'Too many rows at once (maximum 2000).';
  END IF;
  v_year := public.current_academic_year(p_tenant_id);
  IF v_year IS NULL THEN
    RAISE EXCEPTION 'Set a current academic year before entering opening balances.';
  END IF;
  SELECT COALESCE(currency_code, 'KES') INTO v_cur FROM public.tenants WHERE id = p_tenant_id;
  IF v_cur IS NULL OR v_cur !~ '^[A-Z]{3}$' THEN v_cur := 'KES'; END IF;
  v_item := public._ensure_opening_balance_item(p_tenant_id);

  FOR r IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    BEGIN
      v_student := (r->>'student_id')::uuid;
      v_amount := round((r->>'amount')::numeric, 2);
      v_date := (r->>'as_of_date')::date;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'A row has an invalid student, amount or date.';
    END;
    v_notes := NULLIF(left(trim(COALESCE(r->>'notes', '')), 500), '');

    SELECT admission_number INTO v_adm FROM public.students WHERE id = v_student AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'A student in this list does not belong to this school.'; END IF;
    IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 100000000 THEN
      RAISE EXCEPTION 'Opening balance for % must be more than zero.', COALESCE(v_adm, 'a student');
    END IF;
    IF v_date IS NULL OR v_date > v_today OR v_date < DATE '2000-01-01' THEN
      RAISE EXCEPTION 'The as-of date for % must be today or earlier.', COALESCE(v_adm, 'a student');
    END IF;
    IF EXISTS (SELECT 1 FROM public.invoices
                WHERE tenant_id = p_tenant_id AND student_id = v_student AND is_opening_balance
                  AND status NOT IN ('cancelled', 'written_off')) THEN
      RAISE EXCEPTION 'Student % already has an opening balance. Cancel it first to enter a new one.', COALESCE(v_adm, '');
    END IF;

    INSERT INTO public.invoices (tenant_id, student_id, academic_year_id, term_id, issue_date, due_date,
                                 currency, status, notes, created_by, issued_at, is_opening_balance)
    VALUES (p_tenant_id, v_student, v_year, NULL, v_date, v_date, v_cur, 'issued', v_notes, auth.uid(), now(), true)
    RETURNING id INTO v_inv;

    INSERT INTO public.invoice_line_items (tenant_id, invoice_id, fee_item_id, description, quantity, unit_amount, line_total, sort_order)
    VALUES (p_tenant_id, v_inv, v_item, 'Opening balance brought forward as of ' || to_char(v_date, 'YYYY-MM-DD'), 1, v_amount, v_amount, 1);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.create_opening_balances(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_opening_balances(uuid, jsonb) TO authenticated, service_role;