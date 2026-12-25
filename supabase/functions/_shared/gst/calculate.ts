import Decimal from 'decimal.js'
import { getStateName, isUtWithoutLegislature } from './states.ts'
import type {
  BillDocType,
  GstCalculatedLine,
  GstCalculationInput,
  GstCalculationResult,
  HsnSummaryRow,
  TaxRegime,
} from './types.ts'

const ZERO = new Decimal(0)
const HUNDRED = new Decimal(100)

function d(v: string | number | Decimal | undefined | null): Decimal {
  if (v === undefined || v === null || v === '') return ZERO
  return new Decimal(v)
}

function r2(v: Decimal): Decimal {
  return v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
}

function r4(v: Decimal): Decimal {
  return v.toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
}

function roundNearestRupee(v: Decimal): Decimal {
  return v.toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
}

const DOC_TITLES: Record<BillDocType, string> = {
  invoice: 'TAX INVOICE',
  bill_of_supply: 'BILL OF SUPPLY',
  quotation: 'QUOTATION',
  proforma: 'PROFORMA INVOICE',
  credit_note: 'CREDIT NOTE',
  debit_note: 'DEBIT NOTE',
  delivery_challan: 'DELIVERY CHALLAN',
}

export function resolvePlaceOfSupply(input: GstCalculationInput): string {
  if (input.placeOfSupplyOverride) return input.placeOfSupplyOverride
  if (input.supplyType === 'installation' && input.site?.stateCode) {
    return input.site.stateCode
  }
  if (input.supplyType === 'counter') {
    return input.business.stateCode
  }
  if (input.customer.stateCode) {
    return input.customer.stateCode
  }
  return input.business.stateCode
}

/**
 * Pure GST calculation engine (ROUND_HALF_UP, zero floating-point math).
 * Matches all rules in AGENTS.md and CGST Rule 46 compliance requirements.
 */
export function calculateDocumentGst(input: GstCalculationInput): GstCalculationResult {
  const blockingErrors: string[] = []
  const warnings: string[] = []

  const businessState = input.business.stateCode
  const posCode = resolvePlaceOfSupply(input)
  const posName = getStateName(posCode)

  const noTaxBusiness =
    input.business.gstType === 'composition' || input.business.gstType === 'unregistered'

  const allZeroRate =
    input.lines.length > 0 && input.lines.every((l) => d(l.gstRate).lte(ZERO))

  let taxRegime: TaxRegime
  if (input.business.gstType === 'composition') {
    taxRegime = 'exempt_composition'
  } else if (input.business.gstType === 'unregistered') {
    taxRegime = 'unregistered'
  } else if (posCode !== businessState) {
    taxRegime = 'inter_state'
  } else if (isUtWithoutLegislature(posCode)) {
    taxRegime = 'intra_ut'
  } else {
    taxRegime = 'intra_state'
  }

  let resolvedDocType: BillDocType = input.docType
  if (
    input.docType === 'invoice' &&
    (noTaxBusiness || allZeroRate)
  ) {
    resolvedDocType = 'bill_of_supply'
  }

  const documentTitle = DOC_TITLES[resolvedDocType]
  const compositionNotice =
    input.business.gstType === 'composition'
      ? 'Composition taxable person, not eligible to collect tax on supplies'
      : null

  if (input.business.turnoverBand === 'above_5cr') {
    warnings.push(
      'Turnover is above ₹5 crore: government e-invoicing (IRN & signed QR) is compulsory for B2B invoices and exports. This version does not generate IRNs.',
    )
  }

  if (input.lines.length === 0) {
    blockingErrors.push('Add at least one item or service line.')
  }

  // Pass 1: compute line gross and line-level discount
  interface WorkingLine {
    index: number
    input: GstCalculationInput['lines'][number]
    qty: Decimal
    unitRate: Decimal
    gstRate: Decimal
    lineGross: Decimal
    lineDiscount: Decimal
    afterLineDiscount: Decimal
    billDiscountShare: Decimal
  }

  const working: WorkingLine[] = input.lines.map((line, index) => {
    const qty = d(line.quantity)
    const unitRate = d(line.unitRate)
    const effectiveRate = noTaxBusiness ? ZERO : d(line.gstRate)

    if (qty.lte(ZERO)) blockingErrors.push(`Line ${index + 1}: quantity must be greater than zero.`)
    if (unitRate.lt(ZERO)) blockingErrors.push(`Line ${index + 1}: rate cannot be negative.`)
    if (effectiveRate.lt(ZERO) || effectiveRate.gt(HUNDRED)) {
      blockingErrors.push(`Line ${index + 1}: GST rate must be between 0% and 100%.`)
    }

    const lineGross = r2(qty.mul(unitRate))
    const rawDisc = d(line.lineDiscountValue)
    let lineDiscount =
      line.lineDiscountType === 'percent' ? r2(lineGross.mul(rawDisc).div(HUNDRED)) : r2(rawDisc)
    if (lineDiscount.lt(ZERO)) lineDiscount = ZERO
    if (lineDiscount.gt(lineGross)) lineDiscount = lineGross

    return {
      index,
      input: line,
      qty,
      unitRate,
      gstRate: effectiveRate,
      lineGross,
      lineDiscount,
      afterLineDiscount: lineGross.sub(lineDiscount),
      billDiscountShare: ZERO,
    }
  })

  // Pass 2: bill-level discount spread proportionally across lines by value.
  // Any ₹0.01 rounding remainder is absorbed on the last non-zero line.
  const baseTotal = working.reduce((acc, w) => acc.add(w.afterLineDiscount), ZERO)
  const rawBillDisc = d(input.billDiscountValue)
  let totalBillDiscount =
    input.billDiscountType === 'percent'
      ? r2(baseTotal.mul(rawBillDisc).div(HUNDRED))
      : r2(rawBillDisc)
  if (totalBillDiscount.lt(ZERO)) totalBillDiscount = ZERO
  if (totalBillDiscount.gt(baseTotal)) totalBillDiscount = baseTotal

  if (totalBillDiscount.gt(ZERO) && baseTotal.gt(ZERO)) {
    let lastNonZeroIdx = -1
    let allocated = ZERO
    for (let i = 0; i < working.length; i++) {
      const w = working[i]!
      if (w.afterLineDiscount.gt(ZERO)) {
        lastNonZeroIdx = i
        const share = r2(totalBillDiscount.mul(w.afterLineDiscount).div(baseTotal))
        w.billDiscountShare = share
        allocated = allocated.add(share)
      }
    }
    const remainder = totalBillDiscount.sub(allocated)
    if (!remainder.isZero() && lastNonZeroIdx >= 0) {
      const target = working[lastNonZeroIdx]!
      target.billDiscountShare = target.billDiscountShare.add(remainder)
    }
  }

  // Pass 3: taxable value, taxes rounded to 2 decimals per line, HSN summary
  const calcLines: GstCalculatedLine[] = []
  const hsnMap = new Map<
    string,
    {
      hsnSac: string
      gstRate: Decimal
      taxable: Decimal
      cgst: Decimal
      sgst: Decimal
      utgst: Decimal
      igst: Decimal
      qty: Decimal
    }
  >()

  let grossSubtotal = ZERO
  let lineDiscountTotal = ZERO
  let taxableTotal = ZERO
  let cgstTotal = ZERO
  let sgstTotal = ZERO
  let utgstTotal = ZERO
  let igstTotal = ZERO
  let goodsValueInclGst = ZERO

  for (const w of working) {
    const netAmount = w.afterLineDiscount.sub(w.billDiscountShare)
    const rate = w.gstRate
    let taxable: Decimal

    if (w.input.rateIncludesTax && rate.gt(ZERO) && !noTaxBusiness) {
      // Tax-inclusive: discount reduced gross first, then back-calculate taxable value
      taxable = r2(netAmount.mul(HUNDRED).div(HUNDRED.add(rate)))
    } else {
      taxable = r2(netAmount)
    }

    let cgstRate = ZERO
    let sgstRate = ZERO
    let utgstRate = ZERO
    let igstRate = ZERO
    let cgstAmount = ZERO
    let sgstAmount = ZERO
    let utgstAmount = ZERO
    let igstAmount = ZERO

    if (!noTaxBusiness && rate.gt(ZERO)) {
      if (taxRegime === 'inter_state') {
        igstRate = rate
        igstAmount = r2(taxable.mul(igstRate).div(HUNDRED))
      } else if (taxRegime === 'intra_ut') {
        cgstRate = rate.div(2)
        utgstRate = rate.div(2)
        cgstAmount = r2(taxable.mul(cgstRate).div(HUNDRED))
        utgstAmount = r2(taxable.mul(utgstRate).div(HUNDRED))
      } else {
        cgstRate = rate.div(2)
        sgstRate = rate.div(2)
        cgstAmount = r2(taxable.mul(cgstRate).div(HUNDRED))
        sgstAmount = r2(taxable.mul(sgstRate).div(HUNDRED))
      }
    }

    const lineTotal = taxable.add(cgstAmount).add(sgstAmount).add(utgstAmount).add(igstAmount)
    if (w.input.itemKind === 'goods') {
      goodsValueInclGst = goodsValueInclGst.add(lineTotal)
    }

    grossSubtotal = grossSubtotal.add(w.lineGross)
    lineDiscountTotal = lineDiscountTotal.add(w.lineDiscount)
    taxableTotal = taxableTotal.add(taxable)
    cgstTotal = cgstTotal.add(cgstAmount)
    sgstTotal = sgstTotal.add(sgstAmount)
    utgstTotal = utgstTotal.add(utgstAmount)
    igstTotal = igstTotal.add(igstAmount)

    // HSN/SAC validation for tax-charging sales documents (not blocking drafts inside UI, enforced on finalise)
    const isTaxSaleDoc =
      resolvedDocType === 'invoice' ||
      resolvedDocType === 'credit_note' ||
      resolvedDocType === 'debit_note'
    const cleanHsn = w.input.hsnSac.trim()
    if (isTaxSaleDoc && !noTaxBusiness) {
      if (input.business.turnoverBand === 'above_5cr' && cleanHsn.length < 6) {
        blockingErrors.push(
          `Line ${w.index + 1} (${w.input.description}): 6-digit HSN/SAC is mandatory above ₹5 crore turnover.`,
        )
      } else if (
        input.business.turnoverBand === 'up_to_5cr' &&
        input.customer.customerType === 'b2b' &&
        cleanHsn.length < 4
      ) {
        blockingErrors.push(
          `Line ${w.index + 1} (${w.input.description}): 4-digit HSN/SAC is mandatory on B2B invoices.`,
        )
      }
    }

    const hsnKey = `${cleanHsn || 'NA'}::${rate.toFixed(2)}`
    const prev = hsnMap.get(hsnKey)
    if (prev) {
      prev.taxable = prev.taxable.add(taxable)
      prev.cgst = prev.cgst.add(cgstAmount)
      prev.sgst = prev.sgst.add(sgstAmount)
      prev.utgst = prev.utgst.add(utgstAmount)
      prev.igst = prev.igst.add(igstAmount)
      prev.qty = prev.qty.add(w.qty)
    } else {
      hsnMap.set(hsnKey, {
        hsnSac: cleanHsn || '—',
        gstRate: rate,
        taxable,
        cgst: cgstAmount,
        sgst: sgstAmount,
        utgst: utgstAmount,
        igst: igstAmount,
        qty: w.qty,
      })
    }

    calcLines.push({
      lineNo: w.index + 1,
      productId: w.input.productId ?? null,
      itemKind: w.input.itemKind,
      description: w.input.description,
      hsnSac: cleanHsn,
      quantity: w.qty.toFixed(3),
      unit: w.input.unit,
      unitRate: r4(w.unitRate).toFixed(4),
      rateIncludesTax: w.input.rateIncludesTax,
      lineDiscountType: w.input.lineDiscountType,
      lineDiscountValue: r4(d(w.input.lineDiscountValue)).toFixed(4),
      lineGross: w.lineGross.toFixed(2),
      lineDiscountAmount: w.lineDiscount.toFixed(2),
      billDiscountShare: w.billDiscountShare.toFixed(2),
      taxableValue: taxable.toFixed(2),
      gstRate: rate.toFixed(2),
      cgstRate: cgstRate.toFixed(2),
      sgstRate: sgstRate.toFixed(2),
      utgstRate: utgstRate.toFixed(2),
      igstRate: igstRate.toFixed(2),
      cgstAmount: cgstAmount.toFixed(2),
      sgstAmount: sgstAmount.toFixed(2),
      utgstAmount: utgstAmount.toFixed(2),
      igstAmount: igstAmount.toFixed(2),
      lineTotal: lineTotal.toFixed(2),
      warrantyMonths: w.input.warrantyMonths ?? 0,
      serialNumbers: w.input.serialNumbers ?? [],
    })
  }

  const taxTotal = cgstTotal.add(sgstTotal).add(utgstTotal).add(igstTotal)
  const preRoundTotal = taxableTotal.add(taxTotal)
  const grandTotal = roundNearestRupee(preRoundTotal)
  const roundOff = grandTotal.sub(preRoundTotal)
  const payableTotal = input.isRcm && !noTaxBusiness ? roundNearestRupee(taxableTotal) : grandTotal

  // Rule 46(e) unregistered customer >= ₹50,000 check
  const isUnregisteredRecipient = !input.customer.gstin.trim()
  const rule46Value = input.business.rule46CheckMode === 'taxable' ? taxableTotal : grandTotal
  const enforceRule46 =
    (resolvedDocType === 'invoice' ||
      resolvedDocType === 'bill_of_supply' ||
      resolvedDocType === 'debit_note') &&
    isUnregisteredRecipient &&
    rule46Value.gte(new Decimal(50000))

  if (enforceRule46) {
    const missing: string[] = []
    if (!input.customer.name.trim()) missing.push('customer name')
    if (!input.customer.billingAddress.trim()) missing.push('billing address')
    const deliveryAddr = (input.site?.address || input.customer.billingAddress).trim()
    if (!deliveryAddr) missing.push('delivery address')
    if (!posCode || !posName) missing.push('state name and state code')
    if (missing.length > 0) {
      blockingErrors.push(
        `Rule 46(e): For unregistered bills of ₹50,000 or more, ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} compulsory.`,
      )
    }
  }

  // E-way bill reminder (goods value incl. GST, excluding pure service lines)
  const ewayThreshold =
    taxRegime === 'inter_state'
      ? d(input.business.ewayInterstateLimit || '50000')
      : d(input.business.ewayIntrastateLimit || '50000')
  const ewayBillReminder =
    resolvedDocType !== 'quotation' &&
    resolvedDocType !== 'proforma' &&
    ewayThreshold.gt(ZERO) &&
    goodsValueInclGst.gt(ewayThreshold)
  if (ewayBillReminder) {
    warnings.push(
      `E-way bill reminder: goods value (incl. GST) exceeds ₹${ewayThreshold.toFixed(0)}. Generate an e-way bill on the government portal before movement if applicable.`,
    )
  }

  const hsnSummary: HsnSummaryRow[] = Array.from(hsnMap.values())
    .sort((a, b) => a.hsnSac.localeCompare(b.hsnSac) || a.gstRate.comparedTo(b.gstRate))
    .map((h) => ({
      hsnSac: h.hsnSac,
      gstRate: h.gstRate.toFixed(2),
      taxableValue: h.taxable.toFixed(2),
      cgstAmount: h.cgst.toFixed(2),
      sgstAmount: h.sgst.toFixed(2),
      utgstAmount: h.utgst.toFixed(2),
      igstAmount: h.igst.toFixed(2),
      taxTotal: h.cgst.add(h.sgst).add(h.utgst).add(h.igst).toFixed(2),
      totalQty: h.qty.toFixed(3),
    }))

  return {
    resolvedDocType,
    documentTitle,
    compositionNotice,
    placeOfSupplyCode: posCode,
    placeOfSupplyName: posName,
    taxRegime,
    isRcm: input.isRcm,
    lines: calcLines,
    hsnSummary,
    grossSubtotal: grossSubtotal.toFixed(2),
    lineDiscountTotal: lineDiscountTotal.toFixed(2),
    billDiscountTotal: totalBillDiscount.toFixed(2),
    discountTotal: lineDiscountTotal.add(totalBillDiscount).toFixed(2),
    taxableTotal: taxableTotal.toFixed(2),
    cgstTotal: cgstTotal.toFixed(2),
    sgstTotal: sgstTotal.toFixed(2),
    utgstTotal: utgstTotal.toFixed(2),
    igstTotal: igstTotal.toFixed(2),
    taxTotal: taxTotal.toFixed(2),
    preRoundTotal: preRoundTotal.toFixed(2),
    roundOff: roundOff.toFixed(2),
    grandTotal: grandTotal.toFixed(2),
    payableTotal: payableTotal.toFixed(2),
    goodsValueInclGst: goodsValueInclGst.toFixed(2),
    blockingErrors,
    warnings,
    ewayBillReminder,
    einvoiceWarning: input.business.turnoverBand === 'above_5cr',
  }
}
