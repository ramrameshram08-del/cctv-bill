import { Document, Font, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import Decimal from 'decimal.js'
import { amountInWordsINR } from '@gst/words'
import type { DocumentLineRecord, DocumentRecord } from '@/lib/domain-types'
import { formatDateIN, formatINR } from '@/lib/utils'

let fontRegistered = false
function ensureFonts() {
  if (fontRegistered) return
  Font.register({
    family: 'NotoSans',
    fonts: [
      { src: '/fonts/NotoSans-Regular.ttf', fontWeight: 'normal' },
      { src: '/fonts/NotoSans-Bold.ttf', fontWeight: 'bold' },
    ],
  })
  fontRegistered = true
}

const styles = StyleSheet.create({
  page: {
    fontFamily: 'NotoSans',
    fontSize: 8.5,
    padding: 26,
    color: '#111827',
    backgroundColor: '#FFFFFF',
  },
  watermark: {
    position: 'absolute',
    top: '42%',
    left: '14%',
    fontSize: 64,
    fontWeight: 'bold',
    color: '#E5E7EB',
    transform: 'rotate(-30deg)',
    opacity: 0.75,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  headerBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 1.5,
    borderBottomColor: '#111827',
    paddingBottom: 8,
    marginBottom: 8,
  },
  logo: { width: 52, height: 52, objectFit: 'contain', marginRight: 8 },
  bizName: { fontSize: 13, fontWeight: 'bold', marginBottom: 2 },
  muted: { color: '#4B5563', fontSize: 7.5, lineHeight: 1.3 },
  titleBlock: { alignItems: 'flex-end', maxWidth: 185 },
  docTitle: { fontSize: 12, fontWeight: 'bold', textAlign: 'right' },
  copyTag: {
    marginTop: 2,
    fontSize: 7,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderWidth: 0.8,
    borderColor: '#374151',
    borderRadius: 2,
  },
  metaGrid: {
    flexDirection: 'row',
    borderWidth: 0.8,
    borderColor: '#9CA3AF',
    marginBottom: 8,
  },
  metaCol: {
    flex: 1,
    padding: 6,
    borderRightWidth: 0.8,
    borderRightColor: '#9CA3AF',
  },
  metaColLast: { flex: 1, padding: 6 },
  sectionLabel: { fontSize: 7, fontWeight: 'bold', color: '#374151', textTransform: 'uppercase', marginBottom: 2 },
  bold: { fontWeight: 'bold' },
  table: { borderWidth: 0.8, borderColor: '#374151', marginBottom: 8 },
  thead: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    borderBottomWidth: 0.8,
    borderBottomColor: '#374151',
    fontWeight: 'bold',
    fontSize: 7.2,
  },
  tr: {
    flexDirection: 'row',
    borderBottomWidth: 0.5,
    borderBottomColor: '#D1D5DB',
    fontSize: 7.5,
  },
  cell: { padding: 3.5, borderRightWidth: 0.5, borderRightColor: '#D1D5DB' },
  cellLast: { padding: 3.5 },
  right: { textAlign: 'right' },
  center: { textAlign: 'center' },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, gap: 10 },
  totalsBox: { width: 210, borderWidth: 0.8, borderColor: '#374151', padding: 6 },
  totalLine: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 2 },
  grandLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#111827',
    marginTop: 3,
    paddingTop: 3,
    fontSize: 10,
    fontWeight: 'bold',
  },
  footerBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 0.8,
    borderTopColor: '#9CA3AF',
    marginTop: 10,
    paddingTop: 8,
    gap: 10,
  },
  qr: { width: 72, height: 72 },
  sig: { width: 100, height: 34, objectFit: 'contain', alignSelf: 'flex-end' },
  notice: {
    borderWidth: 0.8,
    borderColor: '#374151',
    padding: 4,
    marginBottom: 6,
    fontSize: 7.5,
    textAlign: 'center',
    fontWeight: 'bold',
  },
  pageNum: { position: 'absolute', bottom: 12, right: 26, fontSize: 7, color: '#6B7280' },
})

export interface InvoicePdfProps {
  doc: DocumentRecord
  lines: DocumentLineRecord[]
  copyLabel: string
  upiQrDataUrl?: string | null
  logoUrl?: string | null
  signatureUrl?: string | null
}

export function InvoicePdf({ doc, lines, copyLabel, upiQrDataUrl, logoUrl, signatureUrl }: InvoicePdfProps) {
  ensureFonts()

  const biz = doc.business_snapshot as Record<string, string | undefined>
  const cust = doc.customer_snapshot as Record<string, string | undefined>
  const site = doc.site_snapshot as Record<string, string | undefined>
  const showTax = doc.tax_regime !== 'exempt_composition' && doc.tax_regime !== 'unregistered'
  const isInter = doc.tax_regime === 'inter_state'
  const isUt = doc.tax_regime === 'intra_ut'

  const docTitle =
    String(biz.document_title ?? '') ||
    (doc.doc_type === 'bill_of_supply'
      ? 'BILL OF SUPPLY'
      : doc.doc_type === 'quotation'
        ? 'QUOTATION'
        : doc.doc_type === 'proforma'
          ? 'PROFORMA INVOICE'
          : doc.doc_type === 'credit_note'
            ? 'CREDIT NOTE'
            : doc.doc_type === 'debit_note'
              ? 'DEBIT NOTE'
              : doc.doc_type === 'delivery_challan'
                ? 'DELIVERY CHALLAN'
                : 'TAX INVOICE')

  const hsnRows = (doc.hsn_summary ?? []) as Array<Record<string, string>>

  return (
    <Document title={`${doc.doc_no ?? doc.doc_type}`} author={biz.legal_name ?? ''}>
      <Page size="A4" style={styles.page}>
        {doc.status === 'cancelled' ? <Text style={styles.watermark}>CANCELLED</Text> : null}

        {/* Header */}
        <View style={styles.headerBox}>
          <View style={{ flexDirection: 'row', flex: 1 }}>
            {logoUrl ? <Image src={logoUrl} style={styles.logo} /> : null}
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={styles.bizName}>{biz.trade_name || biz.legal_name || 'Business Name'}</Text>
              {biz.legal_name && biz.trade_name && biz.trade_name !== biz.legal_name ? (
                <Text style={styles.muted}>Legal Name: {biz.legal_name}</Text>
              ) : null}
              <Text style={styles.muted}>
                {[biz.address_line1, biz.address_line2, biz.city, biz.pincode].filter(Boolean).join(', ')}
              </Text>
              <Text style={styles.muted}>
                State: {biz.state_name || ''} ({biz.state_code || ''})
                {biz.phone ? `  |  Ph: ${biz.phone}` : ''}
                {biz.email ? `  |  ${biz.email}` : ''}
              </Text>
              {biz.gstin ? <Text style={[styles.muted, styles.bold]}>GSTIN: {biz.gstin}</Text> : null}
            </View>
          </View>
          <View style={styles.titleBlock}>
            <Text style={styles.docTitle}>{docTitle}</Text>
            <Text style={styles.copyTag}>{copyLabel}</Text>
            <Text style={[styles.muted, { marginTop: 4 }]}>
              No.: <Text style={styles.bold}>{doc.doc_no || 'DRAFT'}</Text>
            </Text>
            <Text style={styles.muted}>Date: {formatDateIN(doc.doc_date)}</Text>
            {doc.due_date ? <Text style={styles.muted}>Due Date: {formatDateIN(doc.due_date)}</Text> : null}
            {doc.valid_until ? <Text style={styles.muted}>Valid Until: {formatDateIN(doc.valid_until)}</Text> : null}
          </View>
        </View>

        {biz.composition_notice ? (
          <Text style={styles.notice}>{biz.composition_notice}</Text>
        ) : null}

        {/* Bill To / Site / Supply Meta */}
        <View style={styles.metaGrid}>
          <View style={styles.metaCol}>
            <Text style={styles.sectionLabel}>Bill To</Text>
            <Text style={styles.bold}>{cust.name || '—'}</Text>
            {cust.billing_address ? <Text style={styles.muted}>{cust.billing_address}</Text> : null}
            <Text style={styles.muted}>
              {[cust.city, cust.pincode].filter(Boolean).join(' - ')}
              {cust.state_code ? ` | State: ${cust.state_name ?? ''} (${cust.state_code})` : ''}
            </Text>
            {cust.mobile ? <Text style={styles.muted}>Mobile: {cust.mobile}</Text> : null}
            {cust.gstin ? <Text style={[styles.muted, styles.bold]}>GSTIN: {cust.gstin}</Text> : null}
          </View>
          <View style={styles.metaCol}>
            <Text style={styles.sectionLabel}>Installation / Delivery Site</Text>
            {site.site_name || site.address ? (
              <>
                {site.site_name ? <Text style={styles.bold}>{site.site_name}</Text> : null}
                <Text style={styles.muted}>{site.address || ''}</Text>
                {site.state_code ? (
                  <Text style={styles.muted}>State: {site.state_name ?? ''} ({site.state_code})</Text>
                ) : null}
              </>
            ) : (
              <Text style={styles.muted}>Same as billing address</Text>
            )}
          </View>
          <View style={styles.metaColLast}>
            <Text style={styles.sectionLabel}>Supply Details</Text>
            <Text style={styles.muted}>
              Place of Supply: {doc.place_of_supply_code || '—'}
            </Text>
            <Text style={styles.muted}>
              Reverse Charge: <Text style={styles.bold}>{doc.is_rcm ? 'Yes' : 'No'}</Text>
            </Text>
            {doc.status === 'cancelled' && doc.cancel_reason ? (
              <Text style={[styles.muted, styles.bold]}>Cancel Reason: {doc.cancel_reason}</Text>
            ) : null}
          </View>
        </View>

        {/* Line Items Table (repeating header across pages) */}
        <View style={styles.table}>
          <View style={styles.thead} fixed>
            <Text style={[styles.cell, { width: 20 }, styles.center]}>#</Text>
            <Text style={[styles.cell, { flex: 2.3 }]}>Description</Text>
            <Text style={[styles.cell, { width: 42 }, styles.center]}>HSN/SAC</Text>
            <Text style={[styles.cell, { width: 32 }, styles.right]}>Qty</Text>
            <Text style={[styles.cell, { width: 26 }, styles.center]}>Unit</Text>
            <Text style={[styles.cell, { width: 48 }, styles.right]}>Rate</Text>
            <Text style={[styles.cell, { width: 38 }, styles.right]}>Disc</Text>
            <Text style={[styles.cell, { width: 52 }, styles.right]}>Taxable</Text>
            {showTax ? (
              <Text style={[styles.cell, { width: 56 }, styles.right]}>
                {isInter ? 'IGST' : isUt ? 'CGST+UTGST' : 'CGST+SGST'}
              </Text>
            ) : null}
            <Text style={[styles.cellLast, { width: 54 }, styles.right]}>Total</Text>
          </View>

          {lines.map((line) => {
            const serials = Array.isArray(line.serial_numbers) ? line.serial_numbers.filter(Boolean) : []
            const discDisplay =
              Number(line.line_discount_value) > 0
                ? line.line_discount_type === 'percent'
                  ? `${Number(line.line_discount_value)}%`
                  : formatINR(line.line_discount_value, false)
                : '—'
            const taxAmt = isInter
              ? line.igst_amount
              : formatINR(
                  new Decimal(line.cgst_amount || 0)
                    .add(line.sgst_amount || 0)
                    .add(line.utgst_amount || 0),
                  false,
                )
            return (
              <View key={line.id || line.line_no} style={styles.tr} wrap={false}>
                <Text style={[styles.cell, { width: 20 }, styles.center]}>{line.line_no}</Text>
                <View style={[styles.cell, { flex: 2.3 }]}>
                  <Text style={styles.bold}>{line.description}</Text>
                  {serials.length > 0 ? (
                    <Text style={styles.muted}>S/N: {serials.join(', ')}</Text>
                  ) : null}
                  {line.warranty_months > 0 ? (
                    <Text style={styles.muted}>Warranty: {line.warranty_months} months</Text>
                  ) : null}
                </View>
                <Text style={[styles.cell, { width: 42 }, styles.center]}>{line.hsn_sac || '—'}</Text>
                <Text style={[styles.cell, { width: 32 }, styles.right]}>{Number(line.quantity)}</Text>
                <Text style={[styles.cell, { width: 26 }, styles.center]}>{line.unit}</Text>
                <Text style={[styles.cell, { width: 48 }, styles.right]}>{formatINR(line.unit_rate, false)}</Text>
                <Text style={[styles.cell, { width: 38 }, styles.right]}>{discDisplay}</Text>
                <Text style={[styles.cell, { width: 52 }, styles.right]}>{formatINR(line.taxable_value, false)}</Text>
                {showTax ? (
                  <Text style={[styles.cell, { width: 56 }, styles.right]}>
                    {Number(line.gst_rate)}%{'\n'}
                    {isInter ? formatINR(line.igst_amount, false) : taxAmt}
                  </Text>
                ) : null}
                <Text style={[styles.cellLast, { width: 54 }, styles.right, styles.bold]}>
                  {formatINR(line.line_total, false)}
                </Text>
              </View>
            )
          })}
        </View>

        {/* HSN Summary + Totals */}
        <View style={styles.summaryRow} wrap={false}>
          <View style={{ flex: 1 }}>
            {showTax && hsnRows.length > 0 ? (
              <View style={styles.table}>
                <View style={styles.thead}>
                  <Text style={[styles.cell, { flex: 1 }]}>HSN/SAC</Text>
                  <Text style={[styles.cell, { width: 34 }, styles.right]}>Rate</Text>
                  <Text style={[styles.cell, { width: 52 }, styles.right]}>Taxable</Text>
                  {isInter ? (
                    <Text style={[styles.cellLast, { width: 52 }, styles.right]}>IGST</Text>
                  ) : (
                    <>
                      <Text style={[styles.cell, { width: 44 }, styles.right]}>CGST</Text>
                      <Text style={[styles.cellLast, { width: 44 }, styles.right]}>{isUt ? 'UTGST' : 'SGST'}</Text>
                    </>
                  )}
                </View>
                {hsnRows.map((h, idx) => (
                  <View key={idx} style={styles.tr}>
                    <Text style={[styles.cell, { flex: 1 }]}>{h.hsnSac}</Text>
                    <Text style={[styles.cell, { width: 34 }, styles.right]}>{Number(h.gstRate)}%</Text>
                    <Text style={[styles.cell, { width: 52 }, styles.right]}>{formatINR(h.taxableValue, false)}</Text>
                    {isInter ? (
                      <Text style={[styles.cellLast, { width: 52 }, styles.right]}>{formatINR(h.igstAmount, false)}</Text>
                    ) : (
                      <>
                        <Text style={[styles.cell, { width: 44 }, styles.right]}>{formatINR(h.cgstAmount, false)}</Text>
                        <Text style={[styles.cellLast, { width: 44 }, styles.right]}>
                          {formatINR(isUt ? h.utgstAmount : h.sgstAmount, false)}
                        </Text>
                      </>
                    )}
                  </View>
                ))}
              </View>
            ) : null}

            <Text style={styles.sectionLabel}>Amount in words</Text>
            <Text style={{ fontSize: 8, marginBottom: 4 }}>{amountInWordsINR(doc.grand_total)}</Text>
            {doc.notes ? <Text style={styles.muted}>Notes: {doc.notes}</Text> : null}
          </View>

          <View style={styles.totalsBox}>
            <View style={styles.totalLine}>
              <Text>Taxable Value</Text>
              <Text>{formatINR(doc.taxable_total)}</Text>
            </View>
            {showTax && !isInter ? (
              <>
                <View style={styles.totalLine}>
                  <Text>CGST</Text>
                  <Text>{formatINR(doc.cgst_total)}</Text>
                </View>
                <View style={styles.totalLine}>
                  <Text>{isUt ? 'UTGST' : 'SGST'}</Text>
                  <Text>{formatINR(isUt ? doc.utgst_total : doc.sgst_total)}</Text>
                </View>
              </>
            ) : null}
            {showTax && isInter ? (
              <View style={styles.totalLine}>
                <Text>IGST</Text>
                <Text>{formatINR(doc.igst_total)}</Text>
              </View>
            ) : null}
            <View style={styles.totalLine}>
              <Text>Round Off</Text>
              <Text>{formatINR(doc.round_off)}</Text>
            </View>
            <View style={styles.grandLine}>
              <Text>Grand Total</Text>
              <Text>{formatINR(doc.grand_total)}</Text>
            </View>
            {doc.is_rcm && showTax ? (
              <View style={[styles.totalLine, { marginTop: 3 }]}>
                <Text style={styles.bold}>Payable (excl. RCM tax)</Text>
                <Text style={styles.bold}>{formatINR(doc.payable_total)}</Text>
              </View>
            ) : null}
            {['invoice', 'bill_of_supply', 'debit_note'].includes(doc.doc_type) ? (
              <>
                <View style={[styles.totalLine, { marginTop: 3 }]}>
                  <Text>Paid</Text>
                  <Text>{formatINR(doc.amount_paid)}</Text>
                </View>
                <View style={styles.totalLine}>
                  <Text style={styles.bold}>Balance Due</Text>
                  <Text style={styles.bold}>{formatINR(doc.balance_due)}</Text>
                </View>
              </>
            ) : null}
          </View>
        </View>

        {/* Footer: Bank + UPI QR + Terms + Signature */}
        <View style={styles.footerBox} wrap={false}>
          <View style={{ flex: 1.2 }}>
            {biz.bank_account_no || biz.bank_name ? (
              <>
                <Text style={styles.sectionLabel}>Bank Details</Text>
                <Text style={styles.muted}>Bank: {biz.bank_name || ''} {biz.bank_branch ? `(${biz.bank_branch})` : ''}</Text>
                <Text style={styles.muted}>A/C Name: {biz.bank_account_name || ''}</Text>
                <Text style={styles.muted}>A/C No: {biz.bank_account_no || ''} | IFSC: {biz.bank_ifsc || ''}</Text>
              </>
            ) : null}
            {doc.terms ? (
              <View style={{ marginTop: 6 }}>
                <Text style={styles.sectionLabel}>Terms &amp; Conditions</Text>
                <Text style={styles.muted}>{doc.terms}</Text>
              </View>
            ) : null}
          </View>

          {upiQrDataUrl ? (
            <View style={{ alignItems: 'center', width: 90 }}>
              <Image src={upiQrDataUrl} style={styles.qr} />
              <Text style={[styles.muted, { textAlign: 'center' }]}>Scan to Pay Balance</Text>
              {biz.upi_id ? <Text style={[styles.muted, { fontSize: 6.5 }]}>{biz.upi_id}</Text> : null}
            </View>
          ) : null}

          <View style={{ width: 130, alignItems: 'flex-end', justifyContent: 'space-between' }}>
            <Text style={styles.muted}>For {biz.trade_name || biz.legal_name || ''}</Text>
            {signatureUrl ? <Image src={signatureUrl} style={styles.sig} /> : <View style={{ height: 32 }} />}
            <Text style={[styles.muted, styles.bold]}>Authorised Signatory</Text>
          </View>
        </View>

        <Text
          style={styles.pageNum}
          render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
          fixed
        />
      </Page>
    </Document>
  )
}
