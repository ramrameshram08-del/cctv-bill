-- CCTV Billing Software — Password-Verified Owner Database Reset RPC
-- Safely clears test/business data while keeping user_profiles, indian_states, hsn_sac_codes,
-- and append-only audit_logs permanently intact.
-- Callable ONLY by service_role (from the password-verifying `reset-database` Edge Function).

CREATE OR REPLACE FUNCTION public.prevent_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'stock_movements'
     AND TG_OP = 'DELETE'
     AND coalesce(current_setting('app.allow_db_reset', true), '') = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Records in % are append-only and cannot be modified or deleted', TG_TABLE_NAME;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_document_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  allow_state_change boolean := coalesce(current_setting('app.allow_doc_state_update', true), '') = 'on';
  allow_reset boolean := coalesce(current_setting('app.allow_db_reset', true), '') = 'on';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' AND NOT allow_state_change THEN
      RAISE EXCEPTION 'Documents can only be created as drafts directly; use the server finalise endpoint';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF allow_reset THEN
      RETURN OLD;
    END IF;
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Finalised documents cannot be deleted; cancel with reason or issue a Credit/Debit Note';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'draft' THEN
    IF NEW.status <> 'draft' AND NOT allow_state_change THEN
      RAISE EXCEPTION 'Finalising a document must run through the server finalise endpoint';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT allow_state_change THEN
    RAISE EXCEPTION 'Finalised document % cannot be edited directly', coalesce(OLD.doc_no, OLD.id::text);
  END IF;

  IF NEW.doc_no IS DISTINCT FROM OLD.doc_no
     OR NEW.fy_code IS DISTINCT FROM OLD.fy_code
     OR NEW.doc_type IS DISTINCT FROM OLD.doc_type
     OR NEW.doc_date IS DISTINCT FROM OLD.doc_date
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.place_of_supply_code IS DISTINCT FROM OLD.place_of_supply_code
     OR NEW.tax_regime IS DISTINCT FROM OLD.tax_regime
     OR NEW.is_rcm IS DISTINCT FROM OLD.is_rcm
     OR NEW.gross_subtotal IS DISTINCT FROM OLD.gross_subtotal
     OR NEW.discount_total IS DISTINCT FROM OLD.discount_total
     OR NEW.taxable_total IS DISTINCT FROM OLD.taxable_total
     OR NEW.cgst_total IS DISTINCT FROM OLD.cgst_total
     OR NEW.sgst_total IS DISTINCT FROM OLD.sgst_total
     OR NEW.utgst_total IS DISTINCT FROM OLD.utgst_total
     OR NEW.igst_total IS DISTINCT FROM OLD.igst_total
     OR NEW.tax_total IS DISTINCT FROM OLD.tax_total
     OR NEW.round_off IS DISTINCT FROM OLD.round_off
     OR NEW.grand_total IS DISTINCT FROM OLD.grand_total
     OR NEW.payable_total IS DISTINCT FROM OLD.payable_total
     OR NEW.business_snapshot IS DISTINCT FROM OLD.business_snapshot
     OR NEW.customer_snapshot IS DISTINCT FROM OLD.customer_snapshot
     OR NEW.site_snapshot IS DISTINCT FROM OLD.site_snapshot
     OR NEW.hsn_summary IS DISTINCT FROM OLD.hsn_summary THEN
    RAISE EXCEPTION 'Financial, tax, number, and snapshot fields of a finalised document are immutable';
  END IF;

  IF OLD.status = 'cancelled' AND NEW.status <> 'cancelled' THEN
    RAISE EXCEPTION 'Cancelled documents cannot be reopened';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_document_line_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_doc_id uuid;
  v_status text;
  allow_state_change boolean := coalesce(current_setting('app.allow_doc_state_update', true), '') = 'on';
  allow_reset boolean := coalesce(current_setting('app.allow_db_reset', true), '') = 'on';
BEGIN
  IF TG_OP = 'DELETE' AND allow_reset THEN
    RETURN OLD;
  END IF;
  v_doc_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.document_id ELSE NEW.document_id END;
  SELECT status INTO v_status FROM public.documents WHERE id = v_doc_id;
  IF v_status IS NOT NULL AND v_status <> 'draft' AND NOT allow_state_change THEN
    RAISE EXCEPTION 'Lines of a finalised document cannot be added, edited, or deleted';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_business_data_tx(
  p_actor_id uuid,
  p_mode text DEFAULT 'transactions',
  p_clear_business boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_owner boolean;
  v_docs integer := 0;
  v_payments integer := 0;
  v_purchases integer := 0;
  v_expenses integer := 0;
  v_customers integer := 0;
  v_products integer := 0;
  v_suppliers integer := 0;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE id = p_actor_id AND is_active = true AND role = 'owner'
  ) INTO v_is_owner;

  IF NOT v_is_owner THEN
    RAISE EXCEPTION 'Only an active owner can reset the database' USING ERRCODE = '42501';
  END IF;

  IF p_mode NOT IN ('transactions', 'full') THEN
    RAISE EXCEPTION 'Invalid reset mode: %', p_mode;
  END IF;

  PERFORM set_config('app.allow_db_reset', 'on', true);
  PERFORM set_config('app.allow_doc_state_update', 'on', true);

  -- Delete transactions in FK-safe order
  DELETE FROM public.payment_allocations;
  DELETE FROM public.payments; GET DIAGNOSTICS v_payments = ROW_COUNT;
  DELETE FROM public.job_photos;
  DELETE FROM public.installation_jobs;
  DELETE FROM public.complaint_tickets;
  DELETE FROM public.amc_visits;
  DELETE FROM public.amc_contracts;
  DELETE FROM public.stock_movements;
  DELETE FROM public.stock_adjustments;
  DELETE FROM public.serial_numbers;
  DELETE FROM public.purchase_lines;
  DELETE FROM public.purchases; GET DIAGNOSTICS v_purchases = ROW_COUNT;
  DELETE FROM public.document_lines;
  DELETE FROM public.documents; GET DIAGNOSTICS v_docs = ROW_COUNT;
  DELETE FROM public.expenses; GET DIAGNOSTICS v_expenses = ROW_COUNT;

  -- Reset counters and stock quantities
  UPDATE public.document_sequences SET next_no = 1, updated_at = now();
  UPDATE public.products SET stock_qty = 0;

  IF p_mode = 'full' THEN
    DELETE FROM public.product_kit_items;
    DELETE FROM public.product_costs;
    DELETE FROM public.products; GET DIAGNOSTICS v_products = ROW_COUNT;
    DELETE FROM public.customer_sites;
    DELETE FROM public.customers; GET DIAGNOSTICS v_customers = ROW_COUNT;
    DELETE FROM public.suppliers; GET DIAGNOSTICS v_suppliers = ROW_COUNT;

    IF p_clear_business THEN
      UPDATE public.business_settings
      SET
        legal_name = '',
        trade_name = '',
        address_line1 = '',
        address_line2 = '',
        city = '',
        pincode = '',
        state_code = NULL,
        phone = '',
        email = '',
        gstin = '',
        pan = '',
        gst_type = 'regular',
        turnover_band = 'up_to_5cr',
        rule46_check_mode = 'total',
        eway_interstate_limit = 50000.00,
        eway_intrastate_limit = 50000.00,
        default_rcm = false,
        default_due_days = 7,
        bank_name = '',
        bank_account_name = '',
        bank_account_no = '',
        bank_ifsc = '',
        bank_branch = '',
        upi_id = '',
        upi_payee_name = '',
        terms_and_conditions = '',
        logo_storage_path = NULL,
        signature_storage_path = NULL,
        onboarding_completed = false,
        updated_by = p_actor_id
      WHERE id = 1;
    END IF;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_table, entity_id, reason, after_data)
  VALUES (
    p_actor_id,
    'database_reset',
    'system',
    p_mode,
    'Owner password-verified database reset',
    jsonb_build_object(
      'mode', p_mode,
      'cleared_business', (p_mode = 'full' AND p_clear_business),
      'deleted_documents', v_docs,
      'deleted_payments', v_payments,
      'deleted_purchases', v_purchases,
      'deleted_expenses', v_expenses,
      'deleted_customers', v_customers,
      'deleted_products', v_products,
      'deleted_suppliers', v_suppliers
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'mode', p_mode,
    'deleted_documents', v_docs,
    'deleted_payments', v_payments,
    'deleted_purchases', v_purchases,
    'deleted_expenses', v_expenses,
    'deleted_customers', v_customers,
    'deleted_products', v_products,
    'deleted_suppliers', v_suppliers
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reset_business_data_tx(uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_business_data_tx(uuid, text, boolean) TO service_role;
