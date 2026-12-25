import Decimal from 'decimal.js'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { AlertBanner, ErrorState, LoadingCard } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, Label, NativeSelect } from '@/components/ui/form-controls'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/primitives'
import { useAuth } from '@/lib/auth'
import {
  useDocuments,
  useExpenses,
  useOwnerProfitSummary,
  usePayments,
  useProducts,
  usePurchases,
  useSerialNumbers,
} from '@/lib/data-hooks'
import { exportCsv, exportExcel } from '@/lib/export'
import { useBusinessSettings } from '@/lib/queries'
import { formatDateIN, formatINR } from '@/lib/utils'

type ReportId =
  | 'sales'
  | 'purchases'
  | 'payments'
  | 'ageing'
  | 'gstr1'
  | 'gstr3b'
  | 'stock'
  | 'serials'
  | 'warranty'
  | 'expenses'
  | 'profit'

export function ReportsPage() {
  const { isOwner } = useAuth()
  const [from, setFrom] = useState(() => {
    const d = new Date()
    d.setDate(1)
    return d.toISOString().slice(0, 10)
  })
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10))
  const [report, setReport] = useState<ReportId>('sales')
  const [todayMs] = useState(() => new Date().setHours(0, 0, 0, 0))

  const bizQ = useBusinessSettings()
  const docsQ = useDocuments()
  const paymentsQ = usePayments()
  const purchasesQ = usePurchases(isOwner)
  const productsQ = useProducts()
  const serialsQ = useSerialNumbers()
  const expensesQ = useExpenses(isOwner)
  const profitQ = useOwnerProfitSummary(from, to, isOwner)

  const bizState = bizQ.data?.state_code || ''
  const inRange = (iso: string) => iso >= from && iso <= to

  const docs = (docsQ.data ?? []).filter((d) => inRange(d.doc_date))
  const salesDocs = docs.filter((d) => (d.doc_type === 'invoice' || d.doc_type === 'bill_of_supply') && d.status !== 'draft')
  const activeSales = salesDocs.filter((d) => d.status !== 'cancelled')
  const creditDebit = docs.filter((d) => (d.doc_type === 'credit_note' || d.doc_type === 'debit_note') && d.status !== 'draft' && d.status !== 'cancelled')
  const purchases = (purchasesQ.data ?? []).filter((p) => inRange(p.bill_date))
  const payments = (paymentsQ.data ?? []).filter((p) => !p.is_voided && inRange(p.payment_date))
  const products = productsQ.data ?? []
  const serials = serialsQ.data ?? []
  const expenses = (expensesQ.data ?? []).filter((e) => inRange(e.expense_date))

  const sumField = <T,>(arr: T[], getter: (x: T) => string | undefined) =>
    arr.reduce((acc, x) => acc.add(getter(x) || 0), new Decimal(0))

  // GSTR-1 classifications
  const b2b = activeSales.filter((d) => Boolean((d.customer_snapshot as Record<string, string>)?.gstin))
  const b2cLarge = activeSales.filter(
    (d) =>
      !((d.customer_snapshot as Record<string, string>)?.gstin) &&
      d.place_of_supply_code !== bizState &&
      new Decimal(d.grand_total).gt(100000),
  )
  const b2cOthers = activeSales.filter((d) => !b2b.includes(d) && !b2cLarge.includes(d))

  const hsnSplit = (subset: typeof activeSales) => {
    const map = new Map<string, { hsn: string; rate: string; taxable: Decimal; cgst: Decimal; sgst: Decimal; utgst: Decimal; igst: Decimal }>()
    for (const d of subset) {
      for (const h of d.hsn_summary ?? []) {
        const key = `${h.hsnSac}::${h.gstRate}`
        const cur = map.get(key) ?? {
          hsn: String(h.hsnSac ?? ''),
          rate: String(h.gstRate ?? '0'),
          taxable: new Decimal(0),
          cgst: new Decimal(0),
          sgst: new Decimal(0),
          utgst: new Decimal(0),
          igst: new Decimal(0),
        }
        cur.taxable = cur.taxable.add(String(h.taxableValue ?? 0))
        cur.cgst = cur.cgst.add(String(h.cgstAmount ?? 0))
        cur.sgst = cur.sgst.add(String(h.sgstAmount ?? 0))
        cur.utgst = cur.utgst.add(String(h.utgstAmount ?? 0))
        cur.igst = cur.igst.add(String(h.igstAmount ?? 0))
        map.set(key, cur)
      }
    }
    return Array.from(map.values())
  }

  // Outstanding ageing
  const allUnpaid = (docsQ.data ?? []).filter(
    (d) => ['invoice', 'bill_of_supply', 'debit_note'].includes(d.doc_type) && ['unpaid', 'partly_paid', 'overdue'].includes(d.status) && Number(d.balance_due) > 0,
  )
  const ageingBuckets = { d0_30: new Decimal(0), d31_60: new Decimal(0), d61_90: new Decimal(0), d90p: new Decimal(0) }
  for (const d of allUnpaid) {
    const age = Math.floor((todayMs - new Date(`${d.doc_date}T00:00:00`).getTime()) / 86400000)
    if (age <= 30) ageingBuckets.d0_30 = ageingBuckets.d0_30.add(d.balance_due)
    else if (age <= 60) ageingBuckets.d31_60 = ageingBuckets.d31_60.add(d.balance_due)
    else if (age <= 90) ageingBuckets.d61_90 = ageingBuckets.d61_90.add(d.balance_due)
    else ageingBuckets.d90p = ageingBuckets.d90p.add(d.balance_due)
  }

  const creditNotes = docs.filter((d) => d.doc_type === 'credit_note' && d.status !== 'draft' && d.status !== 'cancelled')
  const debitNotes = docs.filter((d) => d.doc_type === 'debit_note' && d.status !== 'draft' && d.status !== 'cancelled')
  const purchaseBills = purchases.filter((p) => !p.is_return)
  const purchaseReturns = purchases.filter((p) => p.is_return)
  const outTax = {
    taxable: sumField(activeSales, (d) => d.taxable_total).add(sumField(debitNotes, (d) => d.taxable_total)).sub(sumField(creditNotes, (d) => d.taxable_total)),
    cgst: sumField(activeSales, (d) => d.cgst_total).add(sumField(debitNotes, (d) => d.cgst_total)).sub(sumField(creditNotes, (d) => d.cgst_total)),
    sgst: sumField(activeSales, (d) => d.sgst_total).add(sumField(debitNotes, (d) => d.sgst_total)).sub(sumField(creditNotes, (d) => d.sgst_total)),
    utgst: sumField(activeSales, (d) => d.utgst_total).add(sumField(debitNotes, (d) => d.utgst_total)).sub(sumField(creditNotes, (d) => d.utgst_total)),
    igst: sumField(activeSales, (d) => d.igst_total).add(sumField(debitNotes, (d) => d.igst_total)).sub(sumField(creditNotes, (d) => d.igst_total)),
  }
  const inTax = {
    taxable: sumField(purchaseBills, (p) => p.taxable_total).sub(sumField(purchaseReturns, (p) => p.taxable_total)),
    cgst: sumField(purchaseBills, (p) => p.cgst_total).sub(sumField(purchaseReturns, (p) => p.cgst_total)),
    sgst: sumField(purchaseBills, (p) => p.sgst_total).sub(sumField(purchaseReturns, (p) => p.sgst_total)),
    utgst: sumField(purchaseBills, (p) => p.utgst_total).sub(sumField(purchaseReturns, (p) => p.utgst_total)),
    igst: sumField(purchaseBills, (p) => p.igst_total).sub(sumField(purchaseReturns, (p) => p.igst_total)),
  }

  const buildTable = (): { title: string; headers: string[]; rows: unknown[][] } => {
    switch (report) {
      case 'sales':
        return {
          title: 'Sales Register',
          headers: ['Doc No', 'Date', 'Customer', 'GSTIN', 'POS', 'Status', 'Taxable', 'CGST', 'SGST/UTGST', 'IGST', 'Total'],
          rows: salesDocs.map((d) => [
            d.doc_no, formatDateIN(d.doc_date), (d.customer_snapshot as Record<string, string>)?.name ?? '',
            (d.customer_snapshot as Record<string, string>)?.gstin ?? '', d.place_of_supply_code, d.status,
            d.taxable_total, d.cgst_total, new Decimal(d.sgst_total).add(d.utgst_total).toFixed(2), d.igst_total, d.grand_total,
          ]),
        }
      case 'purchases':
        return {
          title: 'Purchase Register',
          headers: ['Bill No', 'Date', 'Return?', 'Taxable', 'CGST', 'SGST/UTGST', 'IGST', 'Total'],
          rows: purchases.map((p) => [
            p.bill_no, formatDateIN(p.bill_date), p.is_return ? 'Yes' : 'No',
            p.taxable_total, p.cgst_total, new Decimal(p.sgst_total).add(p.utgst_total).toFixed(2), p.igst_total, p.grand_total,
          ]),
        }
      case 'payments':
        return {
          title: 'Payments Received',
          headers: ['Date', 'Mode', 'Reference', 'Amount', 'Unallocated'],
          rows: payments.map((p) => [formatDateIN(p.payment_date), p.mode, p.reference_no, p.amount, p.unallocated_amount]),
        }
      case 'ageing':
        return {
          title: 'Outstanding Ageing',
          headers: ['Doc No', 'Date', 'Customer', 'Payable', 'Paid', 'Balance Due'],
          rows: allUnpaid.map((d) => [d.doc_no, formatDateIN(d.doc_date), (d.customer_snapshot as Record<string, string>)?.name ?? '', d.payable_total, d.amount_paid, d.balance_due]),
        }
      case 'gstr1':
        return {
          title: 'GSTR-1 Helper (For review by your CA)',
          headers: ['Bucket', 'Doc No', 'Date', 'GSTIN', 'POS', 'Status', 'Taxable', 'Tax Total', 'Grand Total'],
          rows: [
            ...b2b.map((d) => ['B2B', d.doc_no, formatDateIN(d.doc_date), (d.customer_snapshot as Record<string, string>)?.gstin ?? '', d.place_of_supply_code, d.status, d.taxable_total, d.tax_total, d.grand_total]),
            ...b2cLarge.map((d) => ['B2CL (>1L)', d.doc_no, formatDateIN(d.doc_date), '', d.place_of_supply_code, d.status, d.taxable_total, d.tax_total, d.grand_total]),
            ...b2cOthers.map((d) => ['B2CS', d.doc_no, formatDateIN(d.doc_date), '', d.place_of_supply_code, d.status, d.taxable_total, d.tax_total, d.grand_total]),
            ...creditDebit.map((d) => [d.doc_type.toUpperCase(), d.doc_no, formatDateIN(d.doc_date), (d.customer_snapshot as Record<string, string>)?.gstin ?? '', d.place_of_supply_code, d.status, d.taxable_total, d.tax_total, d.grand_total]),
          ],
        }
      case 'gstr3b':
        return {
          title: 'GSTR-3B Helper (For review by your CA)',
          headers: ['Type', 'Taxable', 'CGST', 'SGST', 'UTGST', 'IGST'],
          rows: [
            ['Output Tax (Sales)', outTax.taxable.toFixed(2), outTax.cgst.toFixed(2), outTax.sgst.toFixed(2), outTax.utgst.toFixed(2), outTax.igst.toFixed(2)],
            ['Input Tax (Purchases)', inTax.taxable.toFixed(2), inTax.cgst.toFixed(2), inTax.sgst.toFixed(2), inTax.utgst.toFixed(2), inTax.igst.toFixed(2)],
          ],
        }
      case 'stock':
        return {
          title: 'Stock Summary',
          headers: ['Item', 'Category', 'HSN', 'Stock Qty', 'Low Level', 'Unit'],
          rows: products.filter((p) => p.item_kind === 'goods').map((p) => [p.name, p.category, p.hsn_sac, p.stock_qty, p.low_stock_level, p.unit]),
        }
      case 'serials':
        return {
          title: 'Serial Number Register',
          headers: ['Serial No', 'Status', 'Sold Date', 'Warranty Expiry'],
          rows: serials.map((s) => [s.serial_no, s.status, formatDateIN(s.sold_date), formatDateIN(s.warranty_expires_at)]),
        }
      case 'warranty':
        return {
          title: 'Warranty Register',
          headers: ['Serial No', 'Sold Date', 'Warranty Expiry'],
          rows: serials.filter((s) => s.warranty_expires_at).map((s) => [s.serial_no, formatDateIN(s.sold_date), formatDateIN(s.warranty_expires_at)]),
        }
      case 'expenses':
        return {
          title: 'Expenses Register',
          headers: ['Date', 'Category', 'Description', 'Mode', 'Amount'],
          rows: expenses.map((e) => [formatDateIN(e.expense_date), e.category, e.description, e.payment_mode, e.amount]),
        }
      case 'profit':
        return {
          title: 'Profit Summary (Owner only)',
          headers: ['Metric', 'Amount'],
          rows: profitQ.data
            ? [
                ['Taxable Sales (net of CN)', profitQ.data.taxable_sales],
                ['Estimated Goods Cost', profitQ.data.estimated_cost],
                ['Gross Profit', profitQ.data.gross_profit],
                ['Expenses', profitQ.data.expenses],
                ['Net Profit', profitQ.data.net_profit],
              ]
            : [],
        }
    }
  }

  const current = buildTable()

  const handleExcel = async () => {
    const sheets = [{ name: current.title, headers: current.headers, rows: current.rows }]
    if (report === 'gstr1') {
      sheets.push({
        name: 'HSN B2B',
        headers: ['HSN/SAC', 'Rate %', 'Taxable', 'CGST', 'SGST', 'UTGST', 'IGST'],
        rows: hsnSplit(b2b).map((h) => [h.hsn, h.rate, h.taxable.toFixed(2), h.cgst.toFixed(2), h.sgst.toFixed(2), h.utgst.toFixed(2), h.igst.toFixed(2)]),
      })
      sheets.push({
        name: 'HSN B2C',
        headers: ['HSN/SAC', 'Rate %', 'Taxable', 'CGST', 'SGST', 'UTGST', 'IGST'],
        rows: hsnSplit([...b2cLarge, ...b2cOthers]).map((h) => [h.hsn, h.rate, h.taxable.toFixed(2), h.cgst.toFixed(2), h.sgst.toFixed(2), h.utgst.toFixed(2), h.igst.toFixed(2)]),
      })
      sheets.push({
        name: 'Docs Issued',
        headers: ['Doc Type', 'Doc No', 'Date', 'Status'],
        rows: docs.filter((d) => d.status !== 'draft').map((d) => [d.doc_type, d.doc_no, formatDateIN(d.doc_date), d.status]),
      })
    }
    await exportExcel(`${report}_${from}_${to}.xlsx`, sheets)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Reports</h1>
          <p className="text-sm text-[rgb(var(--fg-muted))]">Filter by date and export to CSV or Excel.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => exportCsv(`${report}_${from}_${to}.csv`, current.headers, current.rows)}>
            <Download className="h-4 w-4" />
            CSV
          </Button>
          <Button size="sm" onClick={() => void handleExcel()}>
            <Download className="h-4 w-4" />
            Excel
          </Button>
        </div>
      </div>

      <AlertBanner variant="warning">
        <strong>For review by your CA.</strong> This app prepares helper summaries and does not file GST returns.
      </AlertBanner>

      {from > to ? (
        <AlertBanner variant="danger">Start date cannot be after end date.</AlertBanner>
      ) : null}

      {docsQ.isError ? (
        <ErrorState message={docsQ.error.message} onRetry={() => void docsQ.refetch()} />
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label>Report</Label>
          <NativeSelect value={report} onChange={(e) => setReport(e.target.value as ReportId)}>
            <option value="sales">Sales Register</option>
            {isOwner ? <option value="purchases">Purchase Register</option> : null}
            <option value="payments">Payments</option>
            <option value="ageing">Outstanding Ageing</option>
            <option value="gstr1">GSTR-1 Helper</option>
            {isOwner ? <option value="gstr3b">GSTR-3B Helper</option> : null}
            <option value="stock">Stock</option>
            <option value="serials">Serial Numbers</option>
            <option value="warranty">Warranty</option>
            {isOwner ? <option value="expenses">Expenses</option> : null}
            {isOwner ? <option value="profit">Profit (Owner only)</option> : null}
          </NativeSelect>
        </div>
        <div className="space-y-1"><Label>From</Label><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="space-y-1"><Label>To</Label><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      </div>

      {report === 'ageing' ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="0–30 days" value={formatINR(ageingBuckets.d0_30)} />
          <StatCard label="31–60 days" value={formatINR(ageingBuckets.d31_60)} />
          <StatCard label="61–90 days" value={formatINR(ageingBuckets.d61_90)} />
          <StatCard label="90+ days" value={formatINR(ageingBuckets.d90p)} />
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{current.title}</CardTitle>
          <CardDescription>{current.rows.length} row(s) · {formatDateIN(from)} to {formatDateIN(to)}</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {docsQ.isLoading ? (
            <LoadingCard lines={4} />
          ) : current.rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-[rgb(var(--fg-muted))]">No records in this period.</p>
          ) : (
            <table className="w-full min-w-[600px] text-xs">
              <thead>
                <tr className="border-b border-[rgb(var(--border))] text-left text-[rgb(var(--fg-muted))]">
                  {current.headers.map((h) => <th key={h} className="py-2 pr-3 font-medium">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgb(var(--border))]">
                {current.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((cell, j) => (
                      <td key={j} className="py-2 pr-3 tabular-nums whitespace-nowrap">{String(cell ?? '')}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="pt-4">
        <p className="text-xs text-[rgb(var(--fg-muted))]">{label}</p>
        <p className="mt-1 text-lg font-bold tabular-nums">{value}</p>
      </CardContent>
    </Card>
  )
}
