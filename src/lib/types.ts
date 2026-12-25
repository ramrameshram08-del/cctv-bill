export type UserRole = 'owner' | 'staff'
export type GstType = 'regular' | 'composition' | 'unregistered'
export type TurnoverBand = 'up_to_5cr' | 'above_5cr'
export type Rule46CheckMode = 'total' | 'taxable'
export type DocType =
  | 'invoice'
  | 'bill_of_supply'
  | 'quotation'
  | 'proforma'
  | 'credit_note'
  | 'debit_note'
  | 'delivery_challan'

export interface IndianState {
  code: string
  name: string
  is_ut_without_legislature: boolean
  is_active: boolean
}

export interface HsnSacCode {
  id: string
  code: string
  kind: 'hsn' | 'sac'
  category: string
  description: string
  default_gst_rate: string
  needs_ca_confirmation: boolean
  note: string | null
  updated_at: string
}

export interface BusinessSettings {
  id: number
  legal_name: string
  trade_name: string
  address_line1: string
  address_line2: string
  city: string
  pincode: string
  state_code: string | null
  phone: string
  email: string
  gstin: string
  pan: string
  gst_type: GstType
  turnover_band: TurnoverBand
  rule46_check_mode: Rule46CheckMode
  eway_interstate_limit: string
  eway_intrastate_limit: string
  default_rcm: boolean
  default_due_days: number
  bank_name: string
  bank_account_name: string
  bank_account_no: string
  bank_ifsc: string
  bank_branch: string
  upi_id: string
  upi_payee_name: string
  terms_and_conditions: string
  logo_storage_path: string | null
  signature_storage_path: string | null
  onboarding_completed: boolean
  updated_at: string
}

export interface UserProfile {
  id: string
  email: string
  full_name: string
  phone: string
  role: UserRole
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface DocumentSequence {
  doc_type: DocType
  fy_code: string
  prefix: string
  separator: '/' | '-'
  pad_width: number
  next_no: number
  updated_at: string
}

export interface AuditLogRow {
  id: string
  actor_id: string | null
  action: string
  entity_table: string
  entity_id: string
  before_data: Record<string, unknown> | null
  after_data: Record<string, unknown> | null
  reason: string | null
  created_at: string
}

export interface StorageUsageSummary {
  db_bytes: number
  db_limit_bytes: number
  storage_bytes: number
  storage_limit_bytes: number
  storage_object_count: number
}

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  invoice: 'Tax Invoice',
  bill_of_supply: 'Bill of Supply',
  quotation: 'Quotation',
  proforma: 'Proforma Invoice',
  credit_note: 'Credit Note',
  debit_note: 'Debit Note',
  delivery_challan: 'Delivery Challan',
}
