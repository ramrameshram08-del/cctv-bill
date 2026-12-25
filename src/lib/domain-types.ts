import type { BillDocType, DiscountType, SupplyType, TaxRegime } from '@gst/index'

export interface Customer {
  id: string
  customer_type: 'b2b' | 'b2c'
  name: string
  contact_person: string
  mobile: string
  email: string
  gstin: string
  billing_address: string
  city: string
  pincode: string
  state_code: string | null
  notes: string
  opening_balance: string
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface CustomerSite {
  id: string
  customer_id: string
  site_name: string
  address: string
  city: string
  pincode: string
  state_code: string | null
  contact_name: string
  contact_mobile: string
  is_default: boolean
}

export interface Supplier {
  id: string
  name: string
  contact_person: string
  mobile: string
  email: string
  gstin: string
  address: string
  city: string
  pincode: string
  state_code: string | null
  is_active: boolean
}

export type ProductCategory =
  | 'camera'
  | 'dvr_nvr'
  | 'hard_disk'
  | 'cable'
  | 'power_supply'
  | 'monitor'
  | 'accessory'
  | 'installation'
  | 'amc'
  | 'kit'
  | 'other'

export type ProductUnit = 'Nos' | 'Mtr' | 'Box' | 'Job' | 'Set' | 'Pair' | 'Kg'

export interface Product {
  id: string
  item_kind: 'goods' | 'service' | 'kit'
  category: ProductCategory
  name: string
  sku: string
  brand: string
  model: string
  hsn_sac: string
  unit: ProductUnit
  selling_price: string
  price_includes_tax: boolean
  gst_rate: string
  stock_qty: string
  low_stock_level: string
  track_serial: boolean
  warranty_months: number
  is_active: boolean
}

export interface ProductCost {
  product_id: string
  purchase_price: string
  purchase_includes_tax: boolean
}

export interface ProductKitItem {
  id: string
  kit_product_id: string
  component_product_id: string
  quantity: string
}

export type DocumentStatus =
  | 'draft'
  | 'issued'
  | 'unpaid'
  | 'partly_paid'
  | 'paid'
  | 'overdue'
  | 'accepted'
  | 'rejected'
  | 'converted'
  | 'cancelled'

export interface DocumentRecord {
  id: string
  doc_type: BillDocType
  status: DocumentStatus
  fy_code: string | null
  doc_no: string | null
  doc_date: string
  due_date: string | null
  valid_until: string | null
  customer_id: string | null
  site_id: string | null
  source_doc_id: string | null
  supply_type: SupplyType
  place_of_supply_code: string | null
  tax_regime: TaxRegime
  is_rcm: boolean
  bill_discount_type: DiscountType
  bill_discount_value: string
  gross_subtotal: string
  discount_total: string
  taxable_total: string
  cgst_total: string
  sgst_total: string
  utgst_total: string
  igst_total: string
  tax_total: string
  round_off: string
  grand_total: string
  payable_total: string
  amount_paid: string
  balance_due: string
  business_snapshot: Record<string, unknown>
  customer_snapshot: Record<string, unknown>
  site_snapshot: Record<string, unknown>
  hsn_summary: Array<Record<string, unknown>>
  notes: string
  terms: string
  cancel_reason: string | null
  cancelled_at: string | null
  created_at: string
}

export interface DocumentLineRecord {
  id: string
  document_id: string
  line_no: number
  product_id: string | null
  item_kind: 'goods' | 'service'
  description: string
  hsn_sac: string
  quantity: string
  unit: string
  unit_rate: string
  rate_includes_tax: boolean
  line_discount_type: DiscountType
  line_discount_value: string
  bill_discount_share: string
  taxable_value: string
  gst_rate: string
  cgst_rate: string
  sgst_rate: string
  utgst_rate: string
  igst_rate: string
  cgst_amount: string
  sgst_amount: string
  utgst_amount: string
  igst_amount: string
  line_total: string
  warranty_months: number
  serial_numbers: string[]
}

export interface PaymentRecord {
  id: string
  customer_id: string
  payment_date: string
  amount: string
  unallocated_amount: string
  mode: 'cash' | 'upi' | 'bank_transfer' | 'card' | 'cheque'
  reference_no: string
  is_advance: boolean
  notes: string
  is_voided: boolean
  created_at: string
}

export interface PurchaseRecord {
  id: string
  supplier_id: string
  bill_no: string
  bill_date: string
  is_return: boolean
  place_of_supply_code: string | null
  taxable_total: string
  cgst_total: string
  sgst_total: string
  utgst_total: string
  igst_total: string
  round_off: string
  grand_total: string
  notes: string
  created_at: string
}

export interface SerialNumberRecord {
  id: string
  product_id: string
  serial_no: string
  status: 'in_stock' | 'sold' | 'returned_customer' | 'returned_supplier' | 'defective'
  purchase_id: string | null
  document_id: string | null
  customer_id: string | null
  sold_date: string | null
  warranty_expires_at: string | null
  notes: string
}

export interface InstallationJob {
  id: string
  customer_id: string
  site_id: string | null
  document_id: string | null
  title: string
  technician_name: string
  scheduled_date: string | null
  completed_date: string | null
  status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled'
  notes: string
  created_at: string
}

export interface JobPhoto {
  id: string
  job_id: string
  storage_path: string
  caption: string
  size_bytes: number
  created_at: string
}

export interface AmcContract {
  id: string
  customer_id: string
  site_id: string | null
  document_id: string | null
  start_date: string
  end_date: string
  visits_per_year: number
  contract_value: string
  status: 'active' | 'expired' | 'renewed' | 'cancelled'
  scope_notes: string
}

export interface AmcVisit {
  id: string
  contract_id: string
  scheduled_date: string
  completed_date: string | null
  technician_name: string
  status: 'pending' | 'completed' | 'missed' | 'rescheduled'
  notes: string
}

export interface ComplaintTicket {
  id: string
  customer_id: string
  site_id: string | null
  amc_contract_id: string | null
  serial_number_id: string | null
  title: string
  description: string
  priority: 'low' | 'normal' | 'high' | 'urgent'
  status: 'open' | 'assigned' | 'resolved' | 'closed'
  assigned_to: string
  created_at: string
}

export interface ExpenseRecord {
  id: string
  expense_date: string
  category:
    | 'fuel'
    | 'salary'
    | 'rent'
    | 'utilities'
    | 'tools'
    | 'transport'
    | 'marketing'
    | 'repairs'
    | 'office'
    | 'other'
  description: string
  amount: string
  payment_mode: 'cash' | 'upi' | 'bank_transfer' | 'card' | 'cheque'
  reference_no: string
  created_at: string
}

export interface DashboardSummary {
  today_sales: string
  month_sales: string
  today_collections: string
  month_collections: string
  outstanding: string
  month_gst: string
  low_stock_count: number
  pending_jobs_count: number
  amcs_due_count: number
}

export interface OwnerProfitSummary {
  taxable_sales: string
  estimated_cost: string
  gross_profit: string
  expenses: string
  net_profit: string
}
