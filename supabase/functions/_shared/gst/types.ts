export type GstRegType = 'regular' | 'composition' | 'unregistered'
export type TurnoverBandType = 'up_to_5cr' | 'above_5cr'
export type Rule46Mode = 'total' | 'taxable'
export type SupplyType = 'installation' | 'counter' | 'delivery' | 'service'
export type DiscountType = 'percent' | 'amount'
export type TaxRegime =
  | 'intra_state'
  | 'intra_ut'
  | 'inter_state'
  | 'exempt_composition'
  | 'unregistered'
export type BillDocType =
  | 'invoice'
  | 'bill_of_supply'
  | 'quotation'
  | 'proforma'
  | 'credit_note'
  | 'debit_note'
  | 'delivery_challan'

export interface GstBusinessConfig {
  stateCode: string
  gstType: GstRegType
  turnoverBand: TurnoverBandType
  rule46CheckMode: Rule46Mode
  ewayInterstateLimit: string
  ewayIntrastateLimit: string
}

export interface GstCustomerInfo {
  customerType: 'b2b' | 'b2c'
  name: string
  gstin: string
  billingAddress: string
  stateCode: string | null
}

export interface GstSiteInfo {
  address: string
  stateCode: string | null
}

export interface GstLineInput {
  id?: string
  productId?: string | null
  itemKind: 'goods' | 'service'
  description: string
  hsnSac: string
  quantity: string
  unit: string
  unitRate: string
  rateIncludesTax: boolean
  lineDiscountType: DiscountType
  lineDiscountValue: string
  gstRate: string
  warrantyMonths?: number
  serialNumbers?: string[]
}

export interface GstCalculationInput {
  docType: BillDocType
  docDate: string
  business: GstBusinessConfig
  customer: GstCustomerInfo
  site?: GstSiteInfo | null
  supplyType: SupplyType
  placeOfSupplyOverride?: string | null
  isRcm: boolean
  billDiscountType: DiscountType
  billDiscountValue: string
  lines: GstLineInput[]
}

export interface GstCalculatedLine {
  lineNo: number
  productId: string | null
  itemKind: 'goods' | 'service'
  description: string
  hsnSac: string
  quantity: string
  unit: string
  unitRate: string
  rateIncludesTax: boolean
  lineDiscountType: DiscountType
  lineDiscountValue: string
  lineGross: string
  lineDiscountAmount: string
  billDiscountShare: string
  taxableValue: string
  gstRate: string
  cgstRate: string
  sgstRate: string
  utgstRate: string
  igstRate: string
  cgstAmount: string
  sgstAmount: string
  utgstAmount: string
  igstAmount: string
  lineTotal: string
  warrantyMonths: number
  serialNumbers: string[]
}

export interface HsnSummaryRow {
  hsnSac: string
  gstRate: string
  taxableValue: string
  cgstAmount: string
  sgstAmount: string
  utgstAmount: string
  igstAmount: string
  taxTotal: string
  totalQty: string
}

export interface GstCalculationResult {
  resolvedDocType: BillDocType
  documentTitle: string
  compositionNotice: string | null
  placeOfSupplyCode: string
  placeOfSupplyName: string
  taxRegime: TaxRegime
  isRcm: boolean
  lines: GstCalculatedLine[]
  hsnSummary: HsnSummaryRow[]
  grossSubtotal: string
  lineDiscountTotal: string
  billDiscountTotal: string
  discountTotal: string
  taxableTotal: string
  cgstTotal: string
  sgstTotal: string
  utgstTotal: string
  igstTotal: string
  taxTotal: string
  preRoundTotal: string
  roundOff: string
  grandTotal: string
  payableTotal: string
  goodsValueInclGst: string
  blockingErrors: string[]
  warnings: string[]
  ewayBillReminder: boolean
  einvoiceWarning: boolean
}
