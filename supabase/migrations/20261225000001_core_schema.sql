-- CCTV Billing Software — Core Database Schema
-- Rules:
--   1. Money columns strictly use numeric (NEVER float/real/double).
--   2. Purchase prices live in owner-only `product_costs` (separate table from `products`).
--   3. Finalised documents are immutable and keep JSONB snapshots.

CREATE TABLE public.indian_states (
  code text PRIMARY KEY CHECK (code ~ '^[0-9]{2}$'),
  name text NOT NULL UNIQUE,
  is_ut_without_legislature boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE public.hsn_sac_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[0-9]{4,8}$'),
  kind text NOT NULL CHECK (kind IN ('hsn', 'sac')),
  category text NOT NULL,
  description text NOT NULL,
  default_gst_rate numeric(5,2) NOT NULL DEFAULT 18.00 CHECK (default_gst_rate >= 0 AND default_gst_rate <= 100),
  needs_ca_confirmation boolean NOT NULL DEFAULT true,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.business_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  legal_name text NOT NULL DEFAULT '',
  trade_name text NOT NULL DEFAULT '',
  address_line1 text NOT NULL DEFAULT '',
  address_line2 text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  pincode text NOT NULL DEFAULT '' CHECK (pincode = '' OR pincode ~ '^[0-9]{6}$'),
  state_code text REFERENCES public.indian_states(code),
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  gstin text NOT NULL DEFAULT '' CHECK (gstin = '' OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  pan text NOT NULL DEFAULT '' CHECK (pan = '' OR pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  gst_type text NOT NULL DEFAULT 'regular' CHECK (gst_type IN ('regular', 'composition', 'unregistered')),
  turnover_band text NOT NULL DEFAULT 'up_to_5cr' CHECK (turnover_band IN ('up_to_5cr', 'above_5cr')),
  rule46_check_mode text NOT NULL DEFAULT 'total' CHECK (rule46_check_mode IN ('total', 'taxable')),
  eway_interstate_limit numeric(14,2) NOT NULL DEFAULT 50000.00 CHECK (eway_interstate_limit >= 0),
  eway_intrastate_limit numeric(14,2) NOT NULL DEFAULT 50000.00 CHECK (eway_intrastate_limit >= 0),
  default_rcm boolean NOT NULL DEFAULT false,
  default_due_days integer NOT NULL DEFAULT 7 CHECK (default_due_days >= 0 AND default_due_days <= 365),
  bank_name text NOT NULL DEFAULT '',
  bank_account_name text NOT NULL DEFAULT '',
  bank_account_no text NOT NULL DEFAULT '',
  bank_ifsc text NOT NULL DEFAULT '',
  bank_branch text NOT NULL DEFAULT '',
  upi_id text NOT NULL DEFAULT '',
  upi_payee_name text NOT NULL DEFAULT '',
  terms_and_conditions text NOT NULL DEFAULT '',
  logo_storage_path text,
  signature_storage_path text,
  onboarding_completed boolean NOT NULL DEFAULT false,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.user_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'staff' CHECK (role IN ('owner', 'staff')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX user_profiles_email_lower_idx ON public.user_profiles (lower(email));

CREATE TABLE public.document_sequences (
  doc_type text NOT NULL CHECK (doc_type IN ('invoice', 'bill_of_supply', 'quotation', 'proforma', 'credit_note', 'debit_note', 'delivery_challan')),
  fy_code text NOT NULL CHECK (fy_code ~ '^[0-9]{2}-[0-9]{2}$'),
  prefix text NOT NULL CHECK (prefix ~ '^[A-Za-z0-9-]{1,6}$'),
  separator text NOT NULL DEFAULT '/' CHECK (separator IN ('/', '-')),
  pad_width integer NOT NULL DEFAULT 4 CHECK (pad_width BETWEEN 3 AND 6),
  next_no integer NOT NULL DEFAULT 1 CHECK (next_no >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (doc_type, fy_code),
  CONSTRAINT doc_seq_max_len CHECK (length(prefix) + 1 + length(fy_code) + 1 + pad_width <= 16)
);

CREATE TABLE public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_type text NOT NULL DEFAULT 'b2c' CHECK (customer_type IN ('b2b', 'b2c')),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  contact_person text NOT NULL DEFAULT '',
  mobile text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  gstin text NOT NULL DEFAULT '' CHECK (gstin = '' OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  billing_address text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  pincode text NOT NULL DEFAULT '' CHECK (pincode = '' OR pincode ~ '^[0-9]{6}$'),
  state_code text REFERENCES public.indian_states(code),
  notes text NOT NULL DEFAULT '',
  opening_balance numeric(14,2) NOT NULL DEFAULT 0.00,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX customers_name_idx ON public.customers (lower(name));
CREATE INDEX customers_mobile_idx ON public.customers (mobile) WHERE mobile <> '';

CREATE TABLE public.customer_sites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  site_name text NOT NULL CHECK (length(trim(site_name)) > 0),
  address text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  pincode text NOT NULL DEFAULT '' CHECK (pincode = '' OR pincode ~ '^[0-9]{6}$'),
  state_code text REFERENCES public.indian_states(code),
  contact_name text NOT NULL DEFAULT '',
  contact_mobile text NOT NULL DEFAULT '',
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX customer_sites_customer_idx ON public.customer_sites (customer_id);

CREATE TABLE public.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  contact_person text NOT NULL DEFAULT '',
  mobile text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  gstin text NOT NULL DEFAULT '' CHECK (gstin = '' OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  address text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  pincode text NOT NULL DEFAULT '' CHECK (pincode = '' OR pincode ~ '^[0-9]{6}$'),
  state_code text REFERENCES public.indian_states(code),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- NOTE: NO purchase_price column here! Staff can read `products` without ever seeing cost.
CREATE TABLE public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_kind text NOT NULL DEFAULT 'goods' CHECK (item_kind IN ('goods', 'service', 'kit')),
  category text NOT NULL CHECK (category IN ('camera', 'dvr_nvr', 'hard_disk', 'cable', 'power_supply', 'monitor', 'accessory', 'installation', 'amc', 'kit', 'other')),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  sku text NOT NULL DEFAULT '',
  brand text NOT NULL DEFAULT '',
  model text NOT NULL DEFAULT '',
  hsn_sac text NOT NULL DEFAULT '' CHECK (hsn_sac = '' OR hsn_sac ~ '^[0-9]{4,8}$'),
  unit text NOT NULL DEFAULT 'Nos' CHECK (unit IN ('Nos', 'Mtr', 'Box', 'Job', 'Set', 'Pair', 'Kg')),
  selling_price numeric(14,4) NOT NULL DEFAULT 0.0000 CHECK (selling_price >= 0),
  price_includes_tax boolean NOT NULL DEFAULT false,
  gst_rate numeric(5,2) NOT NULL DEFAULT 18.00 CHECK (gst_rate >= 0 AND gst_rate <= 100),
  stock_qty numeric(14,3) NOT NULL DEFAULT 0.000,
  low_stock_level numeric(14,3) NOT NULL DEFAULT 0.000 CHECK (low_stock_level >= 0),
  track_serial boolean NOT NULL DEFAULT false,
  warranty_months integer NOT NULL DEFAULT 0 CHECK (warranty_months >= 0 AND warranty_months <= 120),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX products_name_idx ON public.products (lower(name));
CREATE INDEX products_category_idx ON public.products (category);

-- Strictly Owner-only table for purchase cost (column-level isolation enforced via RLS)
CREATE TABLE public.product_costs (
  product_id uuid PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
  purchase_price numeric(14,4) NOT NULL DEFAULT 0.0000 CHECK (purchase_price >= 0),
  purchase_includes_tax boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES public.user_profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.product_kit_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kit_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  component_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  UNIQUE (kit_product_id, component_product_id),
  CHECK (kit_product_id <> component_product_id)
);

CREATE TABLE public.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_type text NOT NULL CHECK (doc_type IN ('invoice', 'bill_of_supply', 'quotation', 'proforma', 'credit_note', 'debit_note', 'delivery_challan')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'unpaid', 'partly_paid', 'paid', 'overdue', 'accepted', 'rejected', 'converted', 'cancelled')),
  fy_code text CHECK (fy_code IS NULL OR fy_code ~ '^[0-9]{2}-[0-9]{2}$'),
  doc_no text CHECK (doc_no IS NULL OR doc_no ~ '^[A-Za-z0-9/-]{1,16}$'),
  doc_date date NOT NULL DEFAULT CURRENT_DATE,
  due_date date,
  valid_until date,
  customer_id uuid REFERENCES public.customers(id) ON DELETE RESTRICT,
  site_id uuid REFERENCES public.customer_sites(id) ON DELETE SET NULL,
  source_doc_id uuid REFERENCES public.documents(id) ON DELETE RESTRICT,
  supply_type text NOT NULL DEFAULT 'installation' CHECK (supply_type IN ('installation', 'counter', 'delivery', 'service')),
  place_of_supply_code text REFERENCES public.indian_states(code),
  tax_regime text NOT NULL DEFAULT 'intra_state' CHECK (tax_regime IN ('intra_state', 'intra_ut', 'inter_state', 'exempt_composition', 'unregistered')),
  is_rcm boolean NOT NULL DEFAULT false,
  bill_discount_type text NOT NULL DEFAULT 'amount' CHECK (bill_discount_type IN ('percent', 'amount')),
  bill_discount_value numeric(14,4) NOT NULL DEFAULT 0.0000 CHECK (bill_discount_value >= 0),
  gross_subtotal numeric(14,2) NOT NULL DEFAULT 0.00,
  discount_total numeric(14,2) NOT NULL DEFAULT 0.00,
  taxable_total numeric(14,2) NOT NULL DEFAULT 0.00,
  cgst_total numeric(14,2) NOT NULL DEFAULT 0.00,
  sgst_total numeric(14,2) NOT NULL DEFAULT 0.00,
  utgst_total numeric(14,2) NOT NULL DEFAULT 0.00,
  igst_total numeric(14,2) NOT NULL DEFAULT 0.00,
  tax_total numeric(14,2) NOT NULL DEFAULT 0.00,
  round_off numeric(6,2) NOT NULL DEFAULT 0.00,
  grand_total numeric(14,2) NOT NULL DEFAULT 0.00,
  payable_total numeric(14,2) NOT NULL DEFAULT 0.00,
  amount_paid numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (amount_paid >= 0),
  balance_due numeric(14,2) NOT NULL DEFAULT 0.00,
  business_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  customer_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  site_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  hsn_summary jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text NOT NULL DEFAULT '',
  terms text NOT NULL DEFAULT '',
  cancel_reason text,
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES public.user_profiles(id),
  idempotency_key text UNIQUE,
  finalised_at timestamptz,
  finalised_by uuid REFERENCES public.user_profiles(id),
  created_by uuid REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT doc_number_unique_per_fy UNIQUE (doc_type, fy_code, doc_no),
  CONSTRAINT finalised_requires_number CHECK (status = 'draft' OR (doc_no IS NOT NULL AND fy_code IS NOT NULL)),
  CONSTRAINT cancelled_requires_reason CHECK (status <> 'cancelled' OR length(trim(coalesce(cancel_reason, ''))) > 0)
);

CREATE INDEX documents_doc_type_date_idx ON public.documents (doc_type, doc_date DESC);
CREATE INDEX documents_customer_idx ON public.documents (customer_id);
CREATE INDEX documents_status_idx ON public.documents (status);
CREATE INDEX documents_doc_no_idx ON public.documents (doc_no) WHERE doc_no IS NOT NULL;

CREATE TABLE public.document_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  line_no integer NOT NULL CHECK (line_no >= 1),
  product_id uuid REFERENCES public.products(id) ON DELETE RESTRICT,
  item_kind text NOT NULL DEFAULT 'goods' CHECK (item_kind IN ('goods', 'service')),
  description text NOT NULL CHECK (length(trim(description)) > 0),
  hsn_sac text NOT NULL DEFAULT '',
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL DEFAULT 'Nos',
  unit_rate numeric(14,4) NOT NULL CHECK (unit_rate >= 0),
  rate_includes_tax boolean NOT NULL DEFAULT false,
  line_discount_type text NOT NULL DEFAULT 'percent' CHECK (line_discount_type IN ('percent', 'amount')),
  line_discount_value numeric(14,4) NOT NULL DEFAULT 0.0000 CHECK (line_discount_value >= 0),
  bill_discount_share numeric(14,2) NOT NULL DEFAULT 0.00,
  taxable_value numeric(14,2) NOT NULL DEFAULT 0.00,
  gst_rate numeric(5,2) NOT NULL DEFAULT 18.00 CHECK (gst_rate >= 0 AND gst_rate <= 100),
  cgst_rate numeric(5,2) NOT NULL DEFAULT 0.00,
  sgst_rate numeric(5,2) NOT NULL DEFAULT 0.00,
  utgst_rate numeric(5,2) NOT NULL DEFAULT 0.00,
  igst_rate numeric(5,2) NOT NULL DEFAULT 0.00,
  cgst_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  sgst_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  utgst_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  igst_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  line_total numeric(14,2) NOT NULL DEFAULT 0.00,
  warranty_months integer NOT NULL DEFAULT 0 CHECK (warranty_months >= 0),
  serial_numbers jsonb NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE (document_id, line_no)
);

CREATE INDEX document_lines_document_idx ON public.document_lines (document_id);

CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  payment_date date NOT NULL DEFAULT CURRENT_DATE,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  unallocated_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (unallocated_amount >= 0),
  mode text NOT NULL CHECK (mode IN ('cash', 'upi', 'bank_transfer', 'card', 'cheque')),
  reference_no text NOT NULL DEFAULT '',
  is_advance boolean NOT NULL DEFAULT false,
  notes text NOT NULL DEFAULT '',
  idempotency_key text UNIQUE,
  is_voided boolean NOT NULL DEFAULT false,
  void_reason text,
  created_by uuid REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payment_id, document_id)
);

CREATE TABLE public.purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  bill_no text NOT NULL CHECK (length(trim(bill_no)) > 0),
  bill_date date NOT NULL DEFAULT CURRENT_DATE,
  is_return boolean NOT NULL DEFAULT false,
  source_purchase_id uuid REFERENCES public.purchases(id) ON DELETE RESTRICT,
  place_of_supply_code text REFERENCES public.indian_states(code),
  taxable_total numeric(14,2) NOT NULL DEFAULT 0.00,
  cgst_total numeric(14,2) NOT NULL DEFAULT 0.00,
  sgst_total numeric(14,2) NOT NULL DEFAULT 0.00,
  utgst_total numeric(14,2) NOT NULL DEFAULT 0.00,
  igst_total numeric(14,2) NOT NULL DEFAULT 0.00,
  round_off numeric(6,2) NOT NULL DEFAULT 0.00,
  grand_total numeric(14,2) NOT NULL DEFAULT 0.00,
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.purchase_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL REFERENCES public.purchases(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
  unit_cost numeric(14,4) NOT NULL CHECK (unit_cost >= 0),
  gst_rate numeric(5,2) NOT NULL DEFAULT 18.00,
  taxable_value numeric(14,2) NOT NULL DEFAULT 0.00,
  cgst_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  sgst_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  utgst_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  igst_amount numeric(14,2) NOT NULL DEFAULT 0.00,
  line_total numeric(14,2) NOT NULL DEFAULT 0.00
);

CREATE TABLE public.stock_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  qty_delta numeric(14,3) NOT NULL CHECK (qty_delta <> 0),
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  created_by uuid REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.serial_numbers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  serial_no text NOT NULL UNIQUE CHECK (length(trim(serial_no)) > 0),
  status text NOT NULL DEFAULT 'in_stock' CHECK (status IN ('in_stock', 'sold', 'returned_customer', 'returned_supplier', 'defective')),
  purchase_id uuid REFERENCES public.purchases(id) ON DELETE RESTRICT,
  document_id uuid REFERENCES public.documents(id) ON DELETE RESTRICT,
  customer_id uuid REFERENCES public.customers(id) ON DELETE RESTRICT,
  sold_date date,
  warranty_expires_at date,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX serial_numbers_product_idx ON public.serial_numbers (product_id, status);
CREATE INDEX serial_numbers_customer_idx ON public.serial_numbers (customer_id) WHERE customer_id IS NOT NULL;

CREATE TABLE public.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  movement_type text NOT NULL CHECK (movement_type IN ('purchase', 'purchase_return', 'sale', 'sale_cancel', 'credit_note', 'debit_note', 'challan_out', 'challan_return', 'adjustment')),
  qty_delta numeric(14,3) NOT NULL CHECK (qty_delta <> 0),
  ref_table text NOT NULL,
  ref_id uuid NOT NULL,
  note text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX stock_movements_product_idx ON public.stock_movements (product_id, created_at DESC);

CREATE TABLE public.installation_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  site_id uuid REFERENCES public.customer_sites(id) ON DELETE SET NULL,
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (length(trim(title)) > 0),
  technician_name text NOT NULL DEFAULT '',
  scheduled_date date,
  completed_date date,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'in_progress', 'completed', 'cancelled')),
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.job_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.installation_jobs(id) ON DELETE CASCADE,
  storage_path text NOT NULL UNIQUE,
  caption text NOT NULL DEFAULT '',
  size_bytes integer NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  uploaded_by uuid REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.amc_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  site_id uuid REFERENCES public.customer_sites(id) ON DELETE SET NULL,
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  visits_per_year integer NOT NULL DEFAULT 4 CHECK (visits_per_year BETWEEN 1 AND 12),
  contract_value numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (contract_value >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'renewed', 'cancelled')),
  scope_notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

CREATE TABLE public.amc_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES public.amc_contracts(id) ON DELETE CASCADE,
  scheduled_date date NOT NULL,
  completed_date date,
  technician_name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'missed', 'rescheduled')),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.complaint_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  site_id uuid REFERENCES public.customer_sites(id) ON DELETE SET NULL,
  amc_contract_id uuid REFERENCES public.amc_contracts(id) ON DELETE SET NULL,
  serial_number_id uuid REFERENCES public.serial_numbers(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (length(trim(title)) > 0),
  description text NOT NULL DEFAULT '',
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'assigned', 'resolved', 'closed')),
  assigned_to text NOT NULL DEFAULT '',
  resolved_at timestamptz,
  created_by uuid REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  category text NOT NULL CHECK (category IN ('fuel', 'salary', 'rent', 'utilities', 'tools', 'transport', 'marketing', 'repairs', 'office', 'other')),
  description text NOT NULL CHECK (length(trim(description)) > 0),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  payment_mode text NOT NULL DEFAULT 'cash' CHECK (payment_mode IN ('cash', 'upi', 'bank_transfer', 'card', 'cheque')),
  reference_no text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  action text NOT NULL,
  entity_table text NOT NULL,
  entity_id text NOT NULL,
  before_data jsonb,
  after_data jsonb,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_logs_created_idx ON public.audit_logs (created_at DESC);
CREATE INDEX audit_logs_entity_idx ON public.audit_logs (entity_table, entity_id);
