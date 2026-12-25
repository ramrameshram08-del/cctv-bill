-- CCTV Billing Software — Security, RLS Policies, Immutability & Audit Triggers

-- 1. Lock down anon / public access globally
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;

-- 2. Helper functions
CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    WHERE up.id = auth.uid()
      AND up.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    WHERE up.id = auth.uid()
      AND up.is_active = true
      AND up.role = 'owner'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_fy_code(p_date date DEFAULT CURRENT_DATE)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN EXTRACT(MONTH FROM p_date) >= 4 THEN
      lpad((EXTRACT(YEAR FROM p_date)::int % 100)::text, 2, '0')
      || '-' ||
      lpad(((EXTRACT(YEAR FROM p_date)::int + 1) % 100)::text, 2, '0')
    ELSE
      lpad(((EXTRACT(YEAR FROM p_date)::int - 1) % 100)::text, 2, '0')
      || '-' ||
      lpad((EXTRACT(YEAR FROM p_date)::int % 100)::text, 2, '0')
  END;
$$;

-- 3. updated_at trigger helper
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl text;
BEGIN
  FOR tbl IN SELECT unnest(ARRAY[
    'hsn_sac_codes', 'business_settings', 'user_profiles', 'document_sequences',
    'customers', 'customer_sites', 'suppliers', 'products', 'product_costs',
    'documents', 'serial_numbers', 'installation_jobs', 'amc_contracts',
    'complaint_tickets', 'expenses'
  ]) LOOP
    EXECUTE format(
      'CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 4. Append-only guards for audit_logs and stock_movements
CREATE OR REPLACE FUNCTION public.prevent_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Records in % are append-only and cannot be modified or deleted', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation();

CREATE TRIGGER trg_stock_movements_immutable
  BEFORE UPDATE OR DELETE ON public.stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation();

-- 5. Document & line immutability triggers
CREATE OR REPLACE FUNCTION public.enforce_document_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  allow_state_change boolean := coalesce(current_setting('app.allow_doc_state_update', true), '') = 'on';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' AND NOT allow_state_change THEN
      RAISE EXCEPTION 'Documents can only be created as drafts directly; use the server finalise endpoint';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Finalised documents cannot be deleted; cancel with reason or issue a Credit/Debit Note';
    END IF;
    RETURN OLD;
  END IF;

  -- UPDATE
  IF OLD.status = 'draft' THEN
    IF NEW.status <> 'draft' AND NOT allow_state_change THEN
      RAISE EXCEPTION 'Finalising a document must run through the server finalise endpoint';
    END IF;
    RETURN NEW;
  END IF;

  -- OLD.status is already finalised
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

CREATE TRIGGER trg_documents_immutability
  BEFORE INSERT OR UPDATE OR DELETE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.enforce_document_immutability();

CREATE OR REPLACE FUNCTION public.enforce_document_line_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_doc_id uuid;
  v_status text;
  allow_state_change boolean := coalesce(current_setting('app.allow_doc_state_update', true), '') = 'on';
BEGIN
  v_doc_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.document_id ELSE NEW.document_id END;
  SELECT status INTO v_status FROM public.documents WHERE id = v_doc_id;
  IF v_status IS NOT NULL AND v_status <> 'draft' AND NOT allow_state_change THEN
    RAISE EXCEPTION 'Lines of a finalised document cannot be added, edited, or deleted';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER trg_document_lines_immutability
  BEFORE INSERT OR UPDATE OR DELETE ON public.document_lines
  FOR EACH ROW EXECUTE FUNCTION public.enforce_document_line_immutability();

-- 6. Audit logging helper & triggers
CREATE OR REPLACE FUNCTION public.log_row_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_entity_id text;
  v_before jsonb;
  v_after jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_after := to_jsonb(NEW);
    v_entity_id := coalesce(v_after->>'id', v_after->>'product_id', v_after->>'doc_type', '');
  ELSIF TG_OP = 'UPDATE' THEN
    v_before := to_jsonb(OLD);
    v_after := to_jsonb(NEW);
    v_entity_id := coalesce(v_after->>'id', v_after->>'product_id', v_after->>'doc_type', '');
  ELSE
    v_before := to_jsonb(OLD);
    v_entity_id := coalesce(v_before->>'id', v_before->>'product_id', v_before->>'doc_type', '');
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_table, entity_id, before_data, after_data)
  VALUES (auth.uid(), lower(TG_OP), TG_TABLE_NAME, v_entity_id, v_before, v_after);

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DO $$
DECLARE
  tbl text;
BEGIN
  FOR tbl IN SELECT unnest(ARRAY[
    'business_settings', 'hsn_sac_codes', 'user_profiles', 'document_sequences',
    'customers', 'products', 'product_costs', 'documents', 'payments',
    'purchases', 'expenses', 'stock_adjustments'
  ]) LOOP
    EXECUTE format(
      'CREATE TRIGGER trg_%s_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.log_row_change()',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 7. Owner helper RPC: storage & DB usage summary
CREATE OR REPLACE FUNCTION public.get_storage_usage_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_db_bytes bigint := 0;
  v_storage_bytes bigint := 0;
  v_object_count bigint := 0;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Owner access required' USING ERRCODE = '42501';
  END IF;

  v_db_bytes := pg_database_size(current_database());

  IF to_regclass('storage.objects') IS NOT NULL THEN
    EXECUTE 'SELECT coalesce(sum((metadata->>''size'')::bigint), 0), count(*) FROM storage.objects'
      INTO v_storage_bytes, v_object_count;
  END IF;

  RETURN jsonb_build_object(
    'db_bytes', v_db_bytes,
    'db_limit_bytes', 524288000,
    'storage_bytes', v_storage_bytes,
    'storage_limit_bytes', 1073741824,
    'storage_object_count', v_object_count
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_owner() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_fy_code(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_storage_usage_summary() TO authenticated;

-- 8. Enable RLS on EVERY table in public schema
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tablename);
  END LOOP;
END $$;

-- 9. Grants for authenticated role (RLS restricts rows further)
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT INSERT, UPDATE, DELETE ON
  public.customers, public.customer_sites,
  public.products, public.product_kit_items,
  public.documents, public.document_lines,
  public.payments, public.payment_allocations,
  public.installation_jobs, public.job_photos,
  public.amc_contracts, public.amc_visits,
  public.complaint_tickets,
  public.serial_numbers,
  public.business_settings, public.hsn_sac_codes, public.document_sequences,
  public.suppliers, public.product_costs,
  public.purchases, public.purchase_lines,
  public.stock_adjustments,
  public.expenses
TO authenticated;

-- Hard revoke of writes on append-only/server-managed tables from authenticated
REVOKE INSERT, UPDATE, DELETE ON public.audit_logs FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.stock_movements FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.user_profiles FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.indian_states FROM authenticated;
-- Also hard revoke SELECT on strictly owner-only tables? Keep RLS policy enforcing is_owner() so PostgREST returns [] cleanly (never leaks even existence).

-- 10. RLS Policies
-- Reference tables
CREATE POLICY indian_states_read ON public.indian_states
  FOR SELECT TO authenticated USING (public.is_active_user());

CREATE POLICY hsn_sac_read ON public.hsn_sac_codes
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY hsn_sac_owner_write ON public.hsn_sac_codes
  FOR ALL TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());

-- Business settings & sequences
CREATE POLICY business_settings_read ON public.business_settings
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY business_settings_owner_update ON public.business_settings
  FOR UPDATE TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE POLICY document_sequences_read ON public.document_sequences
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY document_sequences_owner_write ON public.document_sequences
  FOR ALL TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());

-- User profiles (no client write policies; managed by manage-staff Edge Function with service_role)
CREATE POLICY user_profiles_self_or_owner_read ON public.user_profiles
  FOR SELECT TO authenticated USING (id = auth.uid() OR public.is_owner());

-- Audit logs (owner-only read; no client write)
CREATE POLICY audit_logs_owner_read ON public.audit_logs
  FOR SELECT TO authenticated USING (public.is_owner());

-- Strictly owner-only cost, supplier, purchase, adjustment, expense tables
CREATE POLICY product_costs_owner_all ON public.product_costs
  FOR ALL TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE POLICY suppliers_owner_all ON public.suppliers
  FOR ALL TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE POLICY purchases_owner_all ON public.purchases
  FOR ALL TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE POLICY purchase_lines_owner_all ON public.purchase_lines
  FOR ALL TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE POLICY stock_adjustments_owner_all ON public.stock_adjustments
  FOR ALL TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE POLICY expenses_owner_all ON public.expenses
  FOR ALL TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());

-- Customers & sites (active users read/add/edit; delete owner-only)
CREATE POLICY customers_read ON public.customers
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY customers_insert ON public.customers
  FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
CREATE POLICY customers_update ON public.customers
  FOR UPDATE TO authenticated USING (public.is_active_user()) WITH CHECK (public.is_active_user());
CREATE POLICY customers_delete ON public.customers
  FOR DELETE TO authenticated USING (public.is_owner());

CREATE POLICY customer_sites_read ON public.customer_sites
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY customer_sites_write ON public.customer_sites
  FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
CREATE POLICY customer_sites_update ON public.customer_sites
  FOR UPDATE TO authenticated USING (public.is_active_user()) WITH CHECK (public.is_active_user());
CREATE POLICY customer_sites_delete ON public.customer_sites
  FOR DELETE TO authenticated USING (public.is_active_user());

-- Products (no cost columns exist on this table!) & kit items
CREATE POLICY products_read ON public.products
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY products_owner_insert ON public.products
  FOR INSERT TO authenticated WITH CHECK (public.is_owner());
CREATE POLICY products_owner_update ON public.products
  FOR UPDATE TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());
CREATE POLICY products_owner_delete ON public.products
  FOR DELETE TO authenticated USING (public.is_owner());

CREATE POLICY product_kit_items_read ON public.product_kit_items
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY product_kit_items_owner_write ON public.product_kit_items
  FOR ALL TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());

-- Documents & lines (Credit/Debit Notes owner-only for writes; drafts only via client)
CREATE POLICY documents_read ON public.documents
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY documents_insert_draft ON public.documents
  FOR INSERT TO authenticated WITH CHECK (
    public.is_active_user()
    AND status = 'draft'
    AND (
      public.is_owner()
      OR doc_type IN ('invoice', 'bill_of_supply', 'quotation', 'proforma', 'delivery_challan')
    )
  );
CREATE POLICY documents_update_draft ON public.documents
  FOR UPDATE TO authenticated
  USING (
    public.is_active_user()
    AND status = 'draft'
    AND (
      public.is_owner()
      OR doc_type IN ('invoice', 'bill_of_supply', 'quotation', 'proforma', 'delivery_challan')
    )
  )
  WITH CHECK (
    public.is_active_user()
    AND status = 'draft'
    AND (
      public.is_owner()
      OR doc_type IN ('invoice', 'bill_of_supply', 'quotation', 'proforma', 'delivery_challan')
    )
  );
CREATE POLICY documents_delete_draft ON public.documents
  FOR DELETE TO authenticated
  USING (
    public.is_active_user()
    AND status = 'draft'
    AND (
      public.is_owner()
      OR doc_type IN ('invoice', 'bill_of_supply', 'quotation', 'proforma', 'delivery_challan')
    )
  );

CREATE POLICY document_lines_read ON public.document_lines
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY document_lines_write_draft ON public.document_lines
  FOR ALL TO authenticated
  USING (
    public.is_active_user()
    AND EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.id = document_id AND d.status = 'draft'
        AND (public.is_owner() OR d.doc_type IN ('invoice', 'bill_of_supply', 'quotation', 'proforma', 'delivery_challan'))
    )
  )
  WITH CHECK (
    public.is_active_user()
    AND EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.id = document_id AND d.status = 'draft'
        AND (public.is_owner() OR d.doc_type IN ('invoice', 'bill_of_supply', 'quotation', 'proforma', 'delivery_challan'))
    )
  );

-- Payments & allocations (active users record/read; delete/void owner-only)
CREATE POLICY payments_read ON public.payments
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY payments_insert ON public.payments
  FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
CREATE POLICY payments_owner_update ON public.payments
  FOR UPDATE TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE POLICY payment_allocations_read ON public.payment_allocations
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY payment_allocations_insert ON public.payment_allocations
  FOR INSERT TO authenticated WITH CHECK (public.is_active_user());

-- Stock movements & serial numbers
CREATE POLICY stock_movements_read ON public.stock_movements
  FOR SELECT TO authenticated USING (public.is_active_user());

CREATE POLICY serial_numbers_read ON public.serial_numbers
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY serial_numbers_owner_write ON public.serial_numbers
  FOR ALL TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());

-- Field ops (jobs, photos, AMC, tickets)
CREATE POLICY installation_jobs_read ON public.installation_jobs
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY installation_jobs_write ON public.installation_jobs
  FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
CREATE POLICY installation_jobs_update ON public.installation_jobs
  FOR UPDATE TO authenticated USING (public.is_active_user()) WITH CHECK (public.is_active_user());
CREATE POLICY installation_jobs_delete ON public.installation_jobs
  FOR DELETE TO authenticated USING (public.is_owner());

CREATE POLICY job_photos_read ON public.job_photos
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY job_photos_insert ON public.job_photos
  FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
CREATE POLICY job_photos_delete ON public.job_photos
  FOR DELETE TO authenticated USING (public.is_owner());

CREATE POLICY amc_contracts_read ON public.amc_contracts
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY amc_contracts_write ON public.amc_contracts
  FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
CREATE POLICY amc_contracts_update ON public.amc_contracts
  FOR UPDATE TO authenticated USING (public.is_active_user()) WITH CHECK (public.is_active_user());
CREATE POLICY amc_contracts_delete ON public.amc_contracts
  FOR DELETE TO authenticated USING (public.is_owner());

CREATE POLICY amc_visits_read ON public.amc_visits
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY amc_visits_write ON public.amc_visits
  FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
CREATE POLICY amc_visits_update ON public.amc_visits
  FOR UPDATE TO authenticated USING (public.is_active_user()) WITH CHECK (public.is_active_user());

CREATE POLICY complaint_tickets_read ON public.complaint_tickets
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY complaint_tickets_write ON public.complaint_tickets
  FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
CREATE POLICY complaint_tickets_update ON public.complaint_tickets
  FOR UPDATE TO authenticated USING (public.is_active_user()) WITH CHECK (public.is_active_user());
CREATE POLICY complaint_tickets_delete ON public.complaint_tickets
  FOR DELETE TO authenticated USING (public.is_owner());
