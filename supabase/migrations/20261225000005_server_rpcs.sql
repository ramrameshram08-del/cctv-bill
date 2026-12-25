-- CCTV Billing Software — Atomic Server-Side Transactional RPCs
-- Covers: document finalisation + FOR UPDATE numbering + idempotency + stock/serials,
-- cancellation (owner-only), payments & allocation, purchases (owner-only),
-- stock adjustments (owner-only), quotation status transitions, dashboard & profit summaries.

CREATE OR REPLACE FUNCTION public.default_prefix_for_doc_type(p_doc_type text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_doc_type
    WHEN 'invoice' THEN 'INV'
    WHEN 'bill_of_supply' THEN 'BOS'
    WHEN 'quotation' THEN 'QT'
    WHEN 'proforma' THEN 'PI'
    WHEN 'credit_note' THEN 'CN'
    WHEN 'debit_note' THEN 'DN'
    WHEN 'delivery_challan' THEN 'DC'
    ELSE 'DOC'
  END;
$$;

-- Server-only RPC (called by finalize-document Edge Function using service_role)
CREATE OR REPLACE FUNCTION public.finalize_document_tx(
  p_actor_id uuid,
  p_draft_id uuid,
  p_idempotency_key text,
  p_doc jsonb,
  p_lines jsonb,
  p_restock_on_cn boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing record;
  v_doc_type text := p_doc->>'doc_type';
  v_doc_date date := (p_doc->>'doc_date')::date;
  v_fy_code text := public.current_fy_code(v_doc_date);
  v_seq record;
  v_doc_no text;
  v_doc_id uuid;
  v_initial_status text;
  v_line jsonb;
  v_qty numeric(14,3);
  v_product_id uuid;
  v_item_kind text;
  v_serial text;
  v_warranty_months integer;
  v_customer_id uuid := NULLIF(p_doc->>'customer_id', '')::uuid;
  v_source_doc_id uuid := NULLIF(p_doc->>'source_doc_id', '')::uuid;
  v_payable numeric(14,2) := (p_doc->>'payable_total')::numeric(14,2);
  v_movement_type text;
  v_qty_delta numeric(14,3);
BEGIN
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) = 0 THEN
    RAISE EXCEPTION 'idempotency_key is required';
  END IF;

  -- Idempotency: double-tap returns existing finalised document without assigning a second number
  SELECT id, doc_no, fy_code, doc_type, status, grand_total, payable_total
  INTO v_existing
  FROM public.documents
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'id', v_existing.id,
      'doc_no', v_existing.doc_no,
      'fy_code', v_existing.fy_code,
      'doc_type', v_existing.doc_type,
      'status', v_existing.status,
      'grand_total', v_existing.grand_total,
      'payable_total', v_existing.payable_total,
      'idempotent_replay', true
    );
  END IF;

  -- Auto-create sequence row for new Financial Year (e.g. 1 April 2027 -> 27-28)
  INSERT INTO public.document_sequences (doc_type, fy_code, prefix, separator, pad_width, next_no)
  VALUES (v_doc_type, v_fy_code, public.default_prefix_for_doc_type(v_doc_type), '/', 4, 1)
  ON CONFLICT (doc_type, fy_code) DO NOTHING;

  -- Lock sequence row inside transaction so concurrent saves get consecutive unique numbers
  SELECT *
  INTO v_seq
  FROM public.document_sequences
  WHERE doc_type = v_doc_type AND fy_code = v_fy_code
  FOR UPDATE;

  v_doc_no := v_seq.prefix || v_seq.separator || v_fy_code || v_seq.separator || lpad(v_seq.next_no::text, v_seq.pad_width, '0');
  IF length(v_doc_no) > 16 OR v_doc_no !~ '^[A-Za-z0-9/-]{1,16}$' THEN
    RAISE EXCEPTION 'Generated document number % violates Rule 46 format/length (max 16 chars)', v_doc_no;
  END IF;

  UPDATE public.document_sequences
  SET next_no = v_seq.next_no + 1, updated_at = now()
  WHERE doc_type = v_doc_type AND fy_code = v_fy_code;

  v_initial_status := CASE
    WHEN v_doc_type IN ('invoice', 'bill_of_supply', 'debit_note') THEN 'unpaid'
    ELSE 'issued'
  END;

  PERFORM set_config('app.allow_doc_state_update', 'on', true);

  IF p_draft_id IS NOT NULL THEN
    -- Ensure draft exists and is still a draft
    PERFORM 1 FROM public.documents WHERE id = p_draft_id AND status = 'draft' FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Draft document not found or already finalised';
    END IF;
    DELETE FROM public.document_lines WHERE document_id = p_draft_id;
    UPDATE public.documents
    SET
      doc_type = v_doc_type,
      status = v_initial_status,
      fy_code = v_fy_code,
      doc_no = v_doc_no,
      doc_date = v_doc_date,
      due_date = NULLIF(p_doc->>'due_date', '')::date,
      valid_until = NULLIF(p_doc->>'valid_until', '')::date,
      customer_id = v_customer_id,
      site_id = NULLIF(p_doc->>'site_id', '')::uuid,
      source_doc_id = v_source_doc_id,
      supply_type = coalesce(p_doc->>'supply_type', 'installation'),
      place_of_supply_code = p_doc->>'place_of_supply_code',
      tax_regime = p_doc->>'tax_regime',
      is_rcm = coalesce((p_doc->>'is_rcm')::boolean, false),
      bill_discount_type = coalesce(p_doc->>'bill_discount_type', 'amount'),
      bill_discount_value = coalesce((p_doc->>'bill_discount_value')::numeric(14,4), 0),
      gross_subtotal = (p_doc->>'gross_subtotal')::numeric(14,2),
      discount_total = (p_doc->>'discount_total')::numeric(14,2),
      taxable_total = (p_doc->>'taxable_total')::numeric(14,2),
      cgst_total = (p_doc->>'cgst_total')::numeric(14,2),
      sgst_total = (p_doc->>'sgst_total')::numeric(14,2),
      utgst_total = (p_doc->>'utgst_total')::numeric(14,2),
      igst_total = (p_doc->>'igst_total')::numeric(14,2),
      tax_total = (p_doc->>'tax_total')::numeric(14,2),
      round_off = (p_doc->>'round_off')::numeric(6,2),
      grand_total = (p_doc->>'grand_total')::numeric(14,2),
      payable_total = v_payable,
      amount_paid = 0,
      balance_due = CASE WHEN v_doc_type IN ('invoice', 'bill_of_supply', 'debit_note') THEN v_payable ELSE 0 END,
      business_snapshot = coalesce(p_doc->'business_snapshot', '{}'::jsonb),
      customer_snapshot = coalesce(p_doc->'customer_snapshot', '{}'::jsonb),
      site_snapshot = coalesce(p_doc->'site_snapshot', '{}'::jsonb),
      hsn_summary = coalesce(p_doc->'hsn_summary', '[]'::jsonb),
      notes = coalesce(p_doc->>'notes', ''),
      terms = coalesce(p_doc->>'terms', ''),
      idempotency_key = p_idempotency_key,
      finalised_at = now(),
      finalised_by = p_actor_id
    WHERE id = p_draft_id
    RETURNING id INTO v_doc_id;
  ELSE
    INSERT INTO public.documents (
      doc_type, status, fy_code, doc_no, doc_date, due_date, valid_until,
      customer_id, site_id, source_doc_id, supply_type, place_of_supply_code,
      tax_regime, is_rcm, bill_discount_type, bill_discount_value,
      gross_subtotal, discount_total, taxable_total, cgst_total, sgst_total,
      utgst_total, igst_total, tax_total, round_off, grand_total, payable_total,
      amount_paid, balance_due, business_snapshot, customer_snapshot, site_snapshot,
      hsn_summary, notes, terms, idempotency_key, finalised_at, finalised_by, created_by
    ) VALUES (
      v_doc_type, v_initial_status, v_fy_code, v_doc_no, v_doc_date,
      NULLIF(p_doc->>'due_date', '')::date, NULLIF(p_doc->>'valid_until', '')::date,
      v_customer_id, NULLIF(p_doc->>'site_id', '')::uuid, v_source_doc_id,
      coalesce(p_doc->>'supply_type', 'installation'), p_doc->>'place_of_supply_code',
      p_doc->>'tax_regime', coalesce((p_doc->>'is_rcm')::boolean, false),
      coalesce(p_doc->>'bill_discount_type', 'amount'),
      coalesce((p_doc->>'bill_discount_value')::numeric(14,4), 0),
      (p_doc->>'gross_subtotal')::numeric(14,2), (p_doc->>'discount_total')::numeric(14,2),
      (p_doc->>'taxable_total')::numeric(14,2), (p_doc->>'cgst_total')::numeric(14,2),
      (p_doc->>'sgst_total')::numeric(14,2), (p_doc->>'utgst_total')::numeric(14,2),
      (p_doc->>'igst_total')::numeric(14,2), (p_doc->>'tax_total')::numeric(14,2),
      (p_doc->>'round_off')::numeric(6,2), (p_doc->>'grand_total')::numeric(14,2),
      v_payable, 0,
      CASE WHEN v_doc_type IN ('invoice', 'bill_of_supply', 'debit_note') THEN v_payable ELSE 0 END,
      coalesce(p_doc->'business_snapshot', '{}'::jsonb),
      coalesce(p_doc->'customer_snapshot', '{}'::jsonb),
      coalesce(p_doc->'site_snapshot', '{}'::jsonb),
      coalesce(p_doc->'hsn_summary', '[]'::jsonb),
      coalesce(p_doc->>'notes', ''), coalesce(p_doc->>'terms', ''),
      p_idempotency_key, now(), p_actor_id, p_actor_id
    )
    RETURNING id INTO v_doc_id;
  END IF;

  -- Insert immutable lines + stock movement + serial tracking
  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_product_id := NULLIF(v_line->>'product_id', '')::uuid;
    v_item_kind := coalesce(v_line->>'item_kind', 'goods');
    v_qty := (v_line->>'quantity')::numeric(14,3);
    v_warranty_months := coalesce((v_line->>'warranty_months')::integer, 0);

    INSERT INTO public.document_lines (
      document_id, line_no, product_id, item_kind, description, hsn_sac,
      quantity, unit, unit_rate, rate_includes_tax,
      line_discount_type, line_discount_value, bill_discount_share,
      taxable_value, gst_rate, cgst_rate, sgst_rate, utgst_rate, igst_rate,
      cgst_amount, sgst_amount, utgst_amount, igst_amount, line_total,
      warranty_months, serial_numbers
    ) VALUES (
      v_doc_id,
      (v_line->>'line_no')::integer,
      v_product_id,
      v_item_kind,
      v_line->>'description',
      coalesce(v_line->>'hsn_sac', ''),
      v_qty,
      coalesce(v_line->>'unit', 'Nos'),
      (v_line->>'unit_rate')::numeric(14,4),
      coalesce((v_line->>'rate_includes_tax')::boolean, false),
      coalesce(v_line->>'line_discount_type', 'percent'),
      coalesce((v_line->>'line_discount_value')::numeric(14,4), 0),
      coalesce((v_line->>'bill_discount_share')::numeric(14,2), 0),
      (v_line->>'taxable_value')::numeric(14,2),
      (v_line->>'gst_rate')::numeric(5,2),
      (v_line->>'cgst_rate')::numeric(5,2),
      (v_line->>'sgst_rate')::numeric(5,2),
      (v_line->>'utgst_rate')::numeric(5,2),
      (v_line->>'igst_rate')::numeric(5,2),
      (v_line->>'cgst_amount')::numeric(14,2),
      (v_line->>'sgst_amount')::numeric(14,2),
      (v_line->>'utgst_amount')::numeric(14,2),
      (v_line->>'igst_amount')::numeric(14,2),
      (v_line->>'line_total')::numeric(14,2),
      v_warranty_months,
      coalesce(v_line->'serial_numbers', '[]'::jsonb)
    );

    -- Stock movement for goods
    IF v_product_id IS NOT NULL AND v_item_kind = 'goods' THEN
      v_movement_type := NULL;
      v_qty_delta := 0;

      IF v_doc_type IN ('invoice', 'bill_of_supply') THEN
        v_movement_type := 'sale';
        v_qty_delta := -v_qty;
      ELSIF v_doc_type = 'delivery_challan' THEN
        v_movement_type := 'challan_out';
        v_qty_delta := -v_qty;
      ELSIF v_doc_type = 'credit_note' AND p_restock_on_cn THEN
        v_movement_type := 'credit_note';
        v_qty_delta := v_qty;
      END IF;

      IF v_movement_type IS NOT NULL THEN
        UPDATE public.products
        SET stock_qty = stock_qty + v_qty_delta
        WHERE id = v_product_id;

        INSERT INTO public.stock_movements (product_id, movement_type, qty_delta, ref_table, ref_id, note, created_by)
        VALUES (v_product_id, v_movement_type, v_qty_delta, 'documents', v_doc_id, v_doc_no, p_actor_id);
      END IF;

      -- Update serial numbers on sales / credit notes
      FOR v_serial IN SELECT jsonb_array_elements_text(coalesce(v_line->'serial_numbers', '[]'::jsonb)) LOOP
        v_serial := trim(v_serial);
        IF v_serial = '' THEN CONTINUE; END IF;
        IF v_doc_type IN ('invoice', 'bill_of_supply') THEN
          UPDATE public.serial_numbers
          SET
            status = 'sold',
            document_id = v_doc_id,
            customer_id = v_customer_id,
            sold_date = v_doc_date,
            warranty_expires_at = CASE WHEN v_warranty_months > 0 THEN (v_doc_date + make_interval(months => v_warranty_months))::date ELSE NULL END
          WHERE serial_no = v_serial AND status = 'in_stock';
          IF NOT FOUND THEN
            -- Auto-register serial sold if not pre-entered in purchases (keeps traceability without blocking day-1 sales)
            INSERT INTO public.serial_numbers (product_id, serial_no, status, document_id, customer_id, sold_date, warranty_expires_at)
            VALUES (
              v_product_id,
              v_serial,
              'sold',
              v_doc_id,
              v_customer_id,
              v_doc_date,
              CASE WHEN v_warranty_months > 0 THEN (v_doc_date + make_interval(months => v_warranty_months))::date ELSE NULL END
            )
            ON CONFLICT (serial_no) DO NOTHING;
          END IF;
        ELSIF v_doc_type = 'credit_note' AND p_restock_on_cn THEN
          UPDATE public.serial_numbers
          SET status = 'returned_customer'
          WHERE serial_no = v_serial;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  -- Mark source quotation / proforma as converted when converting to invoice
  IF v_source_doc_id IS NOT NULL AND v_doc_type IN ('invoice', 'bill_of_supply') THEN
    UPDATE public.documents
    SET status = 'converted'
    WHERE id = v_source_doc_id AND doc_type IN ('quotation', 'proforma') AND status IN ('issued', 'accepted');
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_table, entity_id, after_data, reason)
  VALUES (
    p_actor_id,
    'finalise',
    'documents',
    v_doc_id::text,
    jsonb_build_object('doc_no', v_doc_no, 'doc_type', v_doc_type, 'grand_total', p_doc->>'grand_total'),
    'Document finalised and numbered on server'
  );

  RETURN jsonb_build_object(
    'id', v_doc_id,
    'doc_no', v_doc_no,
    'fy_code', v_fy_code,
    'doc_type', v_doc_type,
    'status', v_initial_status,
    'grand_total', (p_doc->>'grand_total')::numeric(14,2),
    'payable_total', v_payable,
    'idempotent_replay', false
  );
END;
$$;

-- Owner-only cancellation (never reuses document number; reverses stock & serials)
CREATE OR REPLACE FUNCTION public.cancel_document_tx(
  p_actor_id uuid,
  p_doc_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doc record;
  v_line record;
  v_serial text;
  v_is_owner boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles WHERE id = p_actor_id AND is_active = true AND role = 'owner'
  ) INTO v_is_owner;
  IF NOT v_is_owner THEN
    RAISE EXCEPTION 'Only an active owner can cancel documents' USING ERRCODE = '42501';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'A cancellation reason (at least 3 characters) is required';
  END IF;

  SELECT * INTO v_doc FROM public.documents WHERE id = p_doc_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found';
  END IF;
  IF v_doc.status = 'draft' THEN
    RAISE EXCEPTION 'Delete draft documents instead of cancelling';
  END IF;
  IF v_doc.status = 'cancelled' THEN
    RETURN jsonb_build_object('id', v_doc.id, 'doc_no', v_doc.doc_no, 'status', 'cancelled');
  END IF;

  PERFORM set_config('app.allow_doc_state_update', 'on', true);

  UPDATE public.documents
  SET
    status = 'cancelled',
    cancel_reason = trim(p_reason),
    cancelled_at = now(),
    cancelled_by = p_actor_id,
    balance_due = 0
  WHERE id = p_doc_id;

  -- Reverse stock movement for sales invoices / delivery challans
  IF v_doc.doc_type IN ('invoice', 'bill_of_supply', 'delivery_challan') THEN
    FOR v_line IN SELECT * FROM public.document_lines WHERE document_id = p_doc_id AND product_id IS NOT NULL AND item_kind = 'goods' LOOP
      UPDATE public.products SET stock_qty = stock_qty + v_line.quantity WHERE id = v_line.product_id;
      INSERT INTO public.stock_movements (product_id, movement_type, qty_delta, ref_table, ref_id, note, created_by)
      VALUES (v_line.product_id, 'sale_cancel', v_line.quantity, 'documents', p_doc_id, 'Cancelled ' || v_doc.doc_no, p_actor_id);

      FOR v_serial IN SELECT jsonb_array_elements_text(v_line.serial_numbers) LOOP
        UPDATE public.serial_numbers
        SET status = 'in_stock', document_id = NULL, customer_id = NULL, sold_date = NULL, warranty_expires_at = NULL
        WHERE serial_no = trim(v_serial) AND document_id = p_doc_id;
      END LOOP;
    END LOOP;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_table, entity_id, reason, after_data)
  VALUES (p_actor_id, 'cancel', 'documents', p_doc_id::text, trim(p_reason), jsonb_build_object('doc_no', v_doc.doc_no));

  RETURN jsonb_build_object('id', v_doc.id, 'doc_no', v_doc.doc_no, 'status', 'cancelled');
END;
$$;

-- Authenticated RPC: record payment & allocate across invoices atomically
CREATE OR REPLACE FUNCTION public.record_payment_tx(
  p_customer_id uuid,
  p_payment_date date,
  p_amount numeric(14,2),
  p_mode text,
  p_reference_no text,
  p_notes text,
  p_allocations jsonb,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing record;
  v_payment_id uuid;
  v_alloc jsonb;
  v_doc_id uuid;
  v_alloc_amt numeric(14,2);
  v_total_alloc numeric(14,2) := 0;
  v_doc record;
  v_new_paid numeric(14,2);
  v_new_balance numeric(14,2);
  v_new_status text;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required' USING ERRCODE = '42501';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  IF p_idempotency_key IS NOT NULL AND trim(p_idempotency_key) <> '' THEN
    SELECT id, amount INTO v_existing FROM public.payments WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('id', v_existing.id, 'amount', v_existing.amount, 'idempotent_replay', true);
    END IF;
  END IF;

  INSERT INTO public.payments (
    customer_id, payment_date, amount, unallocated_amount, mode, reference_no, is_advance, notes, idempotency_key, created_by
  ) VALUES (
    p_customer_id, p_payment_date, p_amount, p_amount, p_mode, coalesce(p_reference_no, ''),
    coalesce(jsonb_array_length(p_allocations), 0) = 0, coalesce(p_notes, ''),
    NULLIF(trim(coalesce(p_idempotency_key, '')), ''), auth.uid()
  )
  RETURNING id INTO v_payment_id;

  PERFORM set_config('app.allow_doc_state_update', 'on', true);

  FOR v_alloc IN SELECT * FROM jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) LOOP
    v_doc_id := (v_alloc->>'document_id')::uuid;
    v_alloc_amt := (v_alloc->>'amount')::numeric(14,2);
    IF v_alloc_amt <= 0 THEN CONTINUE; END IF;

    SELECT * INTO v_doc FROM public.documents WHERE id = v_doc_id FOR UPDATE;
    IF NOT FOUND OR v_doc.status = 'cancelled' OR v_doc.status = 'draft' THEN
      RAISE EXCEPTION 'Cannot allocate payment to invalid or cancelled document';
    END IF;
    IF v_alloc_amt > v_doc.balance_due THEN
      RAISE EXCEPTION 'Allocation exceeds balance due on %', v_doc.doc_no;
    END IF;

    v_total_alloc := v_total_alloc + v_alloc_amt;
    IF v_total_alloc > p_amount THEN
      RAISE EXCEPTION 'Total allocations exceed payment amount';
    END IF;

    INSERT INTO public.payment_allocations (payment_id, document_id, amount)
    VALUES (v_payment_id, v_doc_id, v_alloc_amt);

    v_new_paid := v_doc.amount_paid + v_alloc_amt;
    v_new_balance := v_doc.payable_total - v_new_paid;
    v_new_status := CASE
      WHEN v_new_balance <= 0 THEN 'paid'
      WHEN v_new_paid > 0 THEN 'partly_paid'
      ELSE 'unpaid'
    END;

    UPDATE public.documents
    SET amount_paid = v_new_paid, balance_due = greatest(0, v_new_balance), status = v_new_status
    WHERE id = v_doc_id;
  END LOOP;

  UPDATE public.payments
  SET unallocated_amount = p_amount - v_total_alloc,
      is_advance = (p_amount - v_total_alloc) > 0
  WHERE id = v_payment_id;

  RETURN jsonb_build_object(
    'id', v_payment_id,
    'amount', p_amount,
    'allocated', v_total_alloc,
    'unallocated', p_amount - v_total_alloc,
    'idempotent_replay', false
  );
END;
$$;

-- Owner-only RPC: record purchase bill or return with stock movement & serials
CREATE OR REPLACE FUNCTION public.record_purchase_tx(
  p_purchase jsonb,
  p_lines jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_purchase_id uuid;
  v_is_return boolean := coalesce((p_purchase->>'is_return')::boolean, false);
  v_line jsonb;
  v_product_id uuid;
  v_qty numeric(14,3);
  v_qty_delta numeric(14,3);
  v_unit_cost numeric(14,4);
  v_serial text;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Owner access required' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.purchases (
    supplier_id, bill_no, bill_date, is_return, source_purchase_id, place_of_supply_code,
    taxable_total, cgst_total, sgst_total, utgst_total, igst_total, round_off, grand_total, notes, created_by
  ) VALUES (
    (p_purchase->>'supplier_id')::uuid,
    p_purchase->>'bill_no',
    (p_purchase->>'bill_date')::date,
    v_is_return,
    NULLIF(p_purchase->>'source_purchase_id', '')::uuid,
    NULLIF(p_purchase->>'place_of_supply_code', ''),
    (p_purchase->>'taxable_total')::numeric(14,2),
    (p_purchase->>'cgst_total')::numeric(14,2),
    (p_purchase->>'sgst_total')::numeric(14,2),
    (p_purchase->>'utgst_total')::numeric(14,2),
    (p_purchase->>'igst_total')::numeric(14,2),
    (p_purchase->>'round_off')::numeric(6,2),
    (p_purchase->>'grand_total')::numeric(14,2),
    coalesce(p_purchase->>'notes', ''),
    auth.uid()
  )
  RETURNING id INTO v_purchase_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_product_id := (v_line->>'product_id')::uuid;
    v_qty := (v_line->>'quantity')::numeric(14,3);
    v_unit_cost := (v_line->>'unit_cost')::numeric(14,4);
    v_qty_delta := CASE WHEN v_is_return THEN -v_qty ELSE v_qty END;

    INSERT INTO public.purchase_lines (
      purchase_id, product_id, quantity, unit_cost, gst_rate,
      taxable_value, cgst_amount, sgst_amount, utgst_amount, igst_amount, line_total
    ) VALUES (
      v_purchase_id, v_product_id, v_qty, v_unit_cost, (v_line->>'gst_rate')::numeric(5,2),
      (v_line->>'taxable_value')::numeric(14,2), (v_line->>'cgst_amount')::numeric(14,2),
      (v_line->>'sgst_amount')::numeric(14,2), (v_line->>'utgst_amount')::numeric(14,2),
      (v_line->>'igst_amount')::numeric(14,2), (v_line->>'line_total')::numeric(14,2)
    );

    UPDATE public.products SET stock_qty = stock_qty + v_qty_delta WHERE id = v_product_id;
    INSERT INTO public.stock_movements (product_id, movement_type, qty_delta, ref_table, ref_id, note, created_by)
    VALUES (
      v_product_id,
      CASE WHEN v_is_return THEN 'purchase_return' ELSE 'purchase' END,
      v_qty_delta,
      'purchases',
      v_purchase_id,
      p_purchase->>'bill_no',
      auth.uid()
    );

    IF NOT v_is_return THEN
      INSERT INTO public.product_costs (product_id, purchase_price, purchase_includes_tax, updated_by)
      VALUES (v_product_id, v_unit_cost, false, auth.uid())
      ON CONFLICT (product_id) DO UPDATE
      SET purchase_price = EXCLUDED.purchase_price, updated_by = auth.uid(), updated_at = now();
    END IF;

    FOR v_serial IN SELECT jsonb_array_elements_text(coalesce(v_line->'serial_numbers', '[]'::jsonb)) LOOP
      v_serial := trim(v_serial);
      IF v_serial = '' THEN CONTINUE; END IF;
      IF v_is_return THEN
        UPDATE public.serial_numbers SET status = 'returned_supplier' WHERE serial_no = v_serial;
      ELSE
        INSERT INTO public.serial_numbers (product_id, serial_no, status, purchase_id)
        VALUES (v_product_id, v_serial, 'in_stock', v_purchase_id)
        ON CONFLICT (serial_no) DO NOTHING;
      END IF;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object('id', v_purchase_id);
END;
$$;

-- Owner-only stock adjustment
CREATE OR REPLACE FUNCTION public.record_stock_adjustment_tx(
  p_product_id uuid,
  p_qty_delta numeric(14,3),
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Owner access required' USING ERRCODE = '42501';
  END IF;
  IF p_qty_delta = 0 OR length(trim(coalesce(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Non-zero quantity delta and reason are required';
  END IF;

  INSERT INTO public.stock_adjustments (product_id, qty_delta, reason, created_by)
  VALUES (p_product_id, p_qty_delta, trim(p_reason), auth.uid())
  RETURNING id INTO v_id;

  UPDATE public.products SET stock_qty = stock_qty + p_qty_delta WHERE id = p_product_id;

  INSERT INTO public.stock_movements (product_id, movement_type, qty_delta, ref_table, ref_id, note, created_by)
  VALUES (p_product_id, 'adjustment', p_qty_delta, 'stock_adjustments', v_id, trim(p_reason), auth.uid());

  RETURN jsonb_build_object('id', v_id);
END;
$$;

-- Quotation/proforma accept or reject transition
CREATE OR REPLACE FUNCTION public.update_quotation_status_tx(
  p_doc_id uuid,
  p_next_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doc record;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required' USING ERRCODE = '42501';
  END IF;
  IF p_next_status NOT IN ('accepted', 'rejected') THEN
    RAISE EXCEPTION 'Invalid quotation status transition';
  END IF;

  SELECT * INTO v_doc FROM public.documents WHERE id = p_doc_id FOR UPDATE;
  IF NOT FOUND OR v_doc.doc_type NOT IN ('quotation', 'proforma') THEN
    RAISE EXCEPTION 'Quotation or proforma not found';
  END IF;
  IF v_doc.status NOT IN ('issued', 'accepted', 'rejected') THEN
    RAISE EXCEPTION 'Cannot change status of this document';
  END IF;

  PERFORM set_config('app.allow_doc_state_update', 'on', true);
  UPDATE public.documents SET status = p_next_status WHERE id = p_doc_id;
  RETURN jsonb_build_object('id', p_doc_id, 'status', p_next_status);
END;
$$;

-- Dashboard metrics (real DB totals only; zero mock data)
CREATE OR REPLACE FUNCTION public.get_dashboard_summary(p_today date DEFAULT CURRENT_DATE)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_month_start date := date_trunc('month', p_today)::date;
  v_today_sales numeric(14,2) := 0;
  v_month_sales numeric(14,2) := 0;
  v_today_collections numeric(14,2) := 0;
  v_month_collections numeric(14,2) := 0;
  v_outstanding numeric(14,2) := 0;
  v_month_gst numeric(14,2) := 0;
  v_low_stock integer := 0;
  v_pending_jobs integer := 0;
  v_amcs_due integer := 0;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(sum(grand_total), 0) INTO v_today_sales
  FROM public.documents
  WHERE doc_type IN ('invoice', 'bill_of_supply') AND status <> 'draft' AND status <> 'cancelled'
    AND doc_date = p_today;

  SELECT coalesce(sum(grand_total), 0), coalesce(sum(tax_total), 0)
  INTO v_month_sales, v_month_gst
  FROM public.documents
  WHERE doc_type IN ('invoice', 'bill_of_supply') AND status <> 'draft' AND status <> 'cancelled'
    AND doc_date >= v_month_start AND doc_date <= p_today;

  SELECT coalesce(sum(amount), 0) INTO v_today_collections
  FROM public.payments WHERE is_voided = false AND payment_date = p_today;

  SELECT coalesce(sum(amount), 0) INTO v_month_collections
  FROM public.payments WHERE is_voided = false AND payment_date >= v_month_start AND payment_date <= p_today;

  SELECT coalesce(sum(balance_due), 0) INTO v_outstanding
  FROM public.documents
  WHERE doc_type IN ('invoice', 'bill_of_supply', 'debit_note')
    AND status IN ('unpaid', 'partly_paid', 'overdue');

  SELECT count(*)::int INTO v_low_stock
  FROM public.products
  WHERE is_active = true AND item_kind = 'goods' AND stock_qty <= low_stock_level;

  SELECT count(*)::int INTO v_pending_jobs
  FROM public.installation_jobs
  WHERE status IN ('scheduled', 'in_progress');

  SELECT count(*)::int INTO v_amcs_due
  FROM public.amc_contracts
  WHERE status = 'active' AND end_date <= (p_today + 30);

  RETURN jsonb_build_object(
    'today_sales', v_today_sales,
    'month_sales', v_month_sales,
    'today_collections', v_today_collections,
    'month_collections', v_month_collections,
    'outstanding', v_outstanding,
    'month_gst', v_month_gst,
    'low_stock_count', v_low_stock,
    'pending_jobs_count', v_pending_jobs,
    'amcs_due_count', v_amcs_due
  );
END;
$$;

-- Owner-only profit summary (revenue minus estimated cost minus expenses)
CREATE OR REPLACE FUNCTION public.get_owner_profit_summary(p_from date, p_to date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_revenue numeric(14,2) := 0;
  v_cn_revenue numeric(14,2) := 0;
  v_cogs numeric(14,2) := 0;
  v_expenses numeric(14,2) := 0;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Owner access required' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(sum(dl.taxable_value), 0),
         coalesce(sum(CASE WHEN dl.item_kind = 'goods' THEN dl.quantity * coalesce(pc.purchase_price, 0) ELSE 0 END), 0)
  INTO v_revenue, v_cogs
  FROM public.documents d
  JOIN public.document_lines dl ON dl.document_id = d.id
  LEFT JOIN public.product_costs pc ON pc.product_id = dl.product_id
  WHERE d.doc_type IN ('invoice', 'bill_of_supply', 'debit_note')
    AND d.status NOT IN ('draft', 'cancelled')
    AND d.doc_date BETWEEN p_from AND p_to;

  SELECT coalesce(sum(dl.taxable_value), 0)
  INTO v_cn_revenue
  FROM public.documents d
  JOIN public.document_lines dl ON dl.document_id = d.id
  WHERE d.doc_type = 'credit_note'
    AND d.status NOT IN ('draft', 'cancelled')
    AND d.doc_date BETWEEN p_from AND p_to;

  SELECT coalesce(sum(amount), 0)
  INTO v_expenses
  FROM public.expenses
  WHERE expense_date BETWEEN p_from AND p_to;

  RETURN jsonb_build_object(
    'taxable_sales', v_revenue - v_cn_revenue,
    'estimated_cost', round(v_cogs, 2),
    'gross_profit', round((v_revenue - v_cn_revenue) - v_cogs, 2),
    'expenses', v_expenses,
    'net_profit', round((v_revenue - v_cn_revenue) - v_cogs - v_expenses, 2)
  );
END;
$$;

-- Strict execution grants
REVOKE ALL ON FUNCTION public.finalize_document_tx(uuid, uuid, text, jsonb, jsonb, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_document_tx(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_document_tx(uuid, uuid, text, jsonb, jsonb, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_document_tx(uuid, uuid, text) TO service_role;

GRANT EXECUTE ON FUNCTION public.record_payment_tx(uuid, date, numeric, text, text, text, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_purchase_tx(jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_stock_adjustment_tx(uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_quotation_status_tx(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_dashboard_summary(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_owner_profit_summary(date, date) TO authenticated;
