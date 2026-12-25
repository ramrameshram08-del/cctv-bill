import { describe, expect, it } from 'vitest'
import { amountInWordsINR, calculateDocumentGst, getFinancialYearCode, type GstBusinessConfig } from '@gst/index'

const BIZ_MH: GstBusinessConfig = {
  stateCode: '27', // Maharashtra (SGST)
  gstType: 'regular',
  turnoverBand: 'up_to_5cr',
  rule46CheckMode: 'total',
  ewayInterstateLimit: '50000',
  ewayIntrastateLimit: '50000',
}

describe('GST Acceptance Tests (Section 12)', () => {
  it('Case 1: Same state — 4 cameras @ 1500, 1 DVR @ 3500, installation 2000', () => {
    const res = calculateDocumentGst({
      docType: 'invoice',
      docDate: '2026-12-25',
      business: BIZ_MH,
      customer: { customerType: 'b2c', name: 'Walk-in', gstin: '', billingAddress: '', stateCode: '27' },
      supplyType: 'counter',
      isRcm: false,
      billDiscountType: 'amount',
      billDiscountValue: '0',
      lines: [
        { itemKind: 'goods', description: 'Camera', hsnSac: '8525', quantity: '4', unit: 'Nos', unitRate: '1500', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
        { itemKind: 'goods', description: 'DVR', hsnSac: '8521', quantity: '1', unit: 'Nos', unitRate: '3500', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
        { itemKind: 'service', description: 'Installation', hsnSac: '998719', quantity: '1', unit: 'Job', unitRate: '2000', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
      ],
    })
    expect(res.taxableTotal).toBe('11500.00')
    expect(res.cgstTotal).toBe('1035.00')
    expect(res.sgstTotal).toBe('1035.00')
    expect(res.igstTotal).toBe('0.00')
    expect(res.roundOff).toBe('0.00')
    expect(res.grandTotal).toBe('13570.00')
    expect(res.blockingErrors).toEqual([])
  })

  it('Case 2: Inter-state — same bill to Karnataka (29)', () => {
    const res = calculateDocumentGst({
      docType: 'invoice',
      docDate: '2026-12-25',
      business: BIZ_MH,
      customer: { customerType: 'b2c', name: 'Outstation Client', gstin: '', billingAddress: 'Bengaluru', stateCode: '29' },
      supplyType: 'delivery',
      isRcm: false,
      billDiscountType: 'amount',
      billDiscountValue: '0',
      lines: [
        { itemKind: 'goods', description: 'Camera', hsnSac: '8525', quantity: '4', unit: 'Nos', unitRate: '1500', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
        { itemKind: 'goods', description: 'DVR', hsnSac: '8521', quantity: '1', unit: 'Nos', unitRate: '3500', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
        { itemKind: 'service', description: 'Installation', hsnSac: '998719', quantity: '1', unit: 'Job', unitRate: '2000', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
      ],
    })
    expect(res.taxRegime).toBe('inter_state')
    expect(res.taxableTotal).toBe('11500.00')
    expect(res.igstTotal).toBe('2070.00')
    expect(res.cgstTotal).toBe('0.00')
    expect(res.sgstTotal).toBe('0.00')
    expect(res.grandTotal).toBe('13570.00')
  })

  it('Case 3: 10 units @ 1250 with 10% discount, same state', () => {
    const res = calculateDocumentGst({
      docType: 'invoice',
      docDate: '2026-12-25',
      business: BIZ_MH,
      customer: { customerType: 'b2c', name: 'Shop', gstin: '', billingAddress: '', stateCode: '27' },
      supplyType: 'counter',
      isRcm: false,
      billDiscountType: 'amount',
      billDiscountValue: '0',
      lines: [
        { itemKind: 'goods', description: 'Bullet Camera', hsnSac: '8525', quantity: '10', unit: 'Nos', unitRate: '1250', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '10', gstRate: '18' },
      ],
    })
    expect(res.taxableTotal).toBe('11250.00')
    expect(res.cgstTotal).toBe('1012.50')
    expect(res.sgstTotal).toBe('1012.50')
    expect(res.grandTotal).toBe('13275.00')
  })

  it('Case 4: One item @ 1999 including 18% tax, same state', () => {
    const res = calculateDocumentGst({
      docType: 'invoice',
      docDate: '2026-12-25',
      business: BIZ_MH,
      customer: { customerType: 'b2c', name: 'Home User', gstin: '', billingAddress: '', stateCode: '27' },
      supplyType: 'counter',
      isRcm: false,
      billDiscountType: 'amount',
      billDiscountValue: '0',
      lines: [
        { itemKind: 'goods', description: 'Wi-Fi Camera', hsnSac: '8525', quantity: '1', unit: 'Nos', unitRate: '1999', rateIncludesTax: true, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
      ],
    })
    expect(res.taxableTotal).toBe('1694.07')
    expect(res.cgstTotal).toBe('152.47')
    expect(res.sgstTotal).toBe('152.47')
    expect(res.roundOff).toBe('-0.01')
    expect(res.grandTotal).toBe('1999.00')
  })

  it('Case 8: Unregistered customer >= 50,000 without address is blocked', () => {
    const res = calculateDocumentGst({
      docType: 'invoice',
      docDate: '2026-12-25',
      business: BIZ_MH,
      customer: { customerType: 'b2c', name: 'Big Buyer', gstin: '', billingAddress: '', stateCode: '27' },
      supplyType: 'counter',
      isRcm: false,
      billDiscountType: 'amount',
      billDiscountValue: '0',
      lines: [
        { itemKind: 'goods', description: 'Kit', hsnSac: '8525', quantity: '1', unit: 'Set', unitRate: '60000', rateIncludesTax: true, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
      ],
    })
    expect(res.blockingErrors.some((e) => /Rule 46\(e\)/i.test(e))).toBe(true)
    expect(res.ewayBillReminder).toBe(true)
  })
})

describe('Additional GST Rules', () => {
  it('applies UTGST for Chandigarh (04) and SGST for Delhi (07)', () => {
    const ut = calculateDocumentGst({
      docType: 'invoice',
      docDate: '2026-12-25',
      business: { ...BIZ_MH, stateCode: '04' },
      customer: { customerType: 'b2c', name: 'Local', gstin: '', billingAddress: '', stateCode: '04' },
      supplyType: 'counter',
      isRcm: false,
      billDiscountType: 'amount',
      billDiscountValue: '0',
      lines: [
        { itemKind: 'goods', description: 'Cam', hsnSac: '8525', quantity: '1', unit: 'Nos', unitRate: '1000', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
      ],
    })
    expect(ut.taxRegime).toBe('intra_ut')
    expect(ut.utgstTotal).toBe('90.00')
    expect(ut.sgstTotal).toBe('0.00')

    const dl = calculateDocumentGst({
      docType: 'invoice',
      docDate: '2026-12-25',
      business: { ...BIZ_MH, stateCode: '07' },
      customer: { customerType: 'b2c', name: 'Local', gstin: '', billingAddress: '', stateCode: '07' },
      supplyType: 'counter',
      isRcm: false,
      billDiscountType: 'amount',
      billDiscountValue: '0',
      lines: [
        { itemKind: 'goods', description: 'Cam', hsnSac: '8525', quantity: '1', unit: 'Nos', unitRate: '1000', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
      ],
    })
    expect(dl.taxRegime).toBe('intra_state')
    expect(dl.sgstTotal).toBe('90.00')
    expect(dl.utgstTotal).toBe('0.00')
  })

  it('spreads bill-level discount across lines and absorbs 0.01 remainder on last line', () => {
    const res = calculateDocumentGst({
      docType: 'invoice',
      docDate: '2026-12-25',
      business: BIZ_MH,
      customer: { customerType: 'b2c', name: 'Test', gstin: '', billingAddress: '', stateCode: '27' },
      supplyType: 'counter',
      isRcm: false,
      billDiscountType: 'amount',
      billDiscountValue: '100',
      lines: [
        { itemKind: 'goods', description: 'A', hsnSac: '8525', quantity: '1', unit: 'Nos', unitRate: '1000', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
        { itemKind: 'goods', description: 'B', hsnSac: '8525', quantity: '1', unit: 'Nos', unitRate: '1000', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
        { itemKind: 'goods', description: 'C', hsnSac: '8525', quantity: '1', unit: 'Nos', unitRate: '1000', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
      ],
    })
    expect(res.lines.map((l) => l.billDiscountShare)).toEqual(['33.33', '33.33', '33.34'])
    expect(res.billDiscountTotal).toBe('100.00')
    expect(res.taxableTotal).toBe('2900.00')
  })

  it('switches to Bill of Supply for Composition, Unregistered, and 0%-only Regular invoices', () => {
    const comp = calculateDocumentGst({
      docType: 'invoice',
      docDate: '2026-12-25',
      business: { ...BIZ_MH, gstType: 'composition' },
      customer: { customerType: 'b2c', name: 'Test', gstin: '', billingAddress: '', stateCode: '27' },
      supplyType: 'counter',
      isRcm: false,
      billDiscountType: 'amount',
      billDiscountValue: '0',
      lines: [
        { itemKind: 'goods', description: 'A', hsnSac: '8525', quantity: '1', unit: 'Nos', unitRate: '1000', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
      ],
    })
    expect(comp.resolvedDocType).toBe('bill_of_supply')
    expect(comp.taxTotal).toBe('0.00')
    expect(comp.compositionNotice).toMatch(/Composition taxable person/i)

    const zeroRegular = calculateDocumentGst({
      docType: 'invoice',
      docDate: '2026-12-25',
      business: BIZ_MH,
      customer: { customerType: 'b2c', name: 'Test', gstin: '', billingAddress: '', stateCode: '27' },
      supplyType: 'counter',
      isRcm: false,
      billDiscountType: 'amount',
      billDiscountValue: '0',
      lines: [
        { itemKind: 'goods', description: 'Exempt Item', hsnSac: '8525', quantity: '1', unit: 'Nos', unitRate: '500', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '0' },
      ],
    })
    expect(zeroRegular.resolvedDocType).toBe('bill_of_supply')
  })

  it('excludes GST from payableTotal when RCM is Yes', () => {
    const res = calculateDocumentGst({
      docType: 'invoice',
      docDate: '2026-12-25',
      business: BIZ_MH,
      customer: { customerType: 'b2b', name: 'Corp', gstin: '27AABCU9603R1ZM', billingAddress: 'Mumbai', stateCode: '27' },
      supplyType: 'service',
      isRcm: true,
      billDiscountType: 'amount',
      billDiscountValue: '0',
      lines: [
        { itemKind: 'service', description: 'Service', hsnSac: '998719', quantity: '1', unit: 'Job', unitRate: '10000', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
      ],
    })
    expect(res.grandTotal).toBe('11800.00')
    expect(res.payableTotal).toBe('10000.00')
  })

  it('warns e-invoicing and enforces 6-digit HSN above 5 crore', () => {
    const res = calculateDocumentGst({
      docType: 'invoice',
      docDate: '2026-12-25',
      business: { ...BIZ_MH, turnoverBand: 'above_5cr' },
      customer: { customerType: 'b2c', name: 'User', gstin: '', billingAddress: 'Pune', stateCode: '27' },
      supplyType: 'counter',
      isRcm: false,
      billDiscountType: 'amount',
      billDiscountValue: '0',
      lines: [
        { itemKind: 'goods', description: 'Cam', hsnSac: '8525', quantity: '1', unit: 'Nos', unitRate: '1000', rateIncludesTax: false, lineDiscountType: 'percent', lineDiscountValue: '0', gstRate: '18' },
      ],
    })
    expect(res.einvoiceWarning).toBe(true)
    expect(res.blockingErrors.some((e) => /6-digit HSN/i.test(e))).toBe(true)
  })

  it('converts Indian lakh and crore amounts to words and checks FY code', () => {
    expect(amountInWordsINR('13570')).toBe('Rupees Thirteen Thousand Five Hundred Seventy Only')
    expect(amountInWordsINR('1234567.50')).toBe('Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Fifty Paise Only')
    expect(amountInWordsINR('20000000')).toBe('Rupees Two Crore Only')
    expect(getFinancialYearCode('2027-03-31')).toBe('26-27')
    expect(getFinancialYearCode('2027-04-01')).toBe('27-28')
  })
})
