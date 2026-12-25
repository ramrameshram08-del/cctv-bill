import { useQueryClient } from '@tanstack/react-query'
import Decimal from 'decimal.js'
import { ArrowLeft, ArrowRightLeft, Ban, Copy, CreditCard, Download, Printer, Share2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { AlertBanner, ErrorState, LoadingCard } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, Label, NativeSelect } from '@/components/ui/form-controls'
import { Dialog, DialogContent } from '@/components/ui/overlays'
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/primitives'
import { useAuth } from '@/lib/auth'
import { dk, useDocumentDetail } from '@/lib/data-hooks'
import { extractFunctionError, requireSupabase } from '@/lib/supabase'
import { DOC_TYPE_LABELS } from '@/lib/types'
import { formatDateIN, formatINR } from '@/lib/utils'

const COPIES_GOODS = ['Original for Recipient', 'Duplicate for Transporter', 'Triplicate for Supplier']
const COPIES_SERVICE = ['Original for Recipient', 'Duplicate for Supplier']

export function DocumentViewPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { isOwner } = useAuth()
  const detailQ = useDocumentDetail(id)

  const [copyLabel, setCopyLabel] = useState(COPIES_GOODS[0]!)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)

  if (detailQ.isLoading) return <LoadingCard lines={6} />
  if (detailQ.isError) return <ErrorState message={detailQ.error.message} onRetry={() => void detailQ.refetch()} />
  if (!detailQ.data) return null

  const { doc, lines } = detailQ.data
  const biz = doc.business_snapshot as Record<string, string | undefined>
  const cust = doc.customer_snapshot as Record<string, string | undefined>
  const hasGoods = lines.some((l) => l.item_kind === 'goods')
  const copyOptions = hasGoods ? COPIES_GOODS : COPIES_SERVICE
  const isPayableDoc = ['invoice', 'bill_of_supply', 'debit_note'].includes(doc.doc_type)

  const generatePdf = async (action: 'download' | 'share' | 'print') => {
    setPdfBusy(true)
    try {
      const [{ createInvoicePdfBlob, buildPdfFilename, triggerBlobDownload, shareOrDownloadPdf }] = await Promise.all([
        import('@/pdf/pdf-actions'),
      ])
      const sb = requireSupabase()
      let logoUrl: string | null = null
      let signatureUrl: string | null = null
      if (biz.logo_storage_path) {
        const res = await sb.storage.from('business-assets').createSignedUrl(biz.logo_storage_path, 300)
        logoUrl = res.data?.signedUrl ?? null
      }
      if (biz.signature_storage_path) {
        const res = await sb.storage.from('business-assets').createSignedUrl(biz.signature_storage_path, 300)
        signatureUrl = res.data?.signedUrl ?? null
      }
      const blob = await createInvoicePdfBlob({ doc, lines, copyLabel, logoUrl, signatureUrl })
      const filename = buildPdfFilename(doc)
      if (action === 'download') {
        triggerBlobDownload(blob, filename)
      } else if (action === 'share') {
        const result = await shareOrDownloadPdf(blob, filename, doc.doc_no || 'Invoice')
        toast.success(result === 'shared' ? 'Shared PDF.' : 'Share sheet unavailable; PDF downloaded instead.')
      } else {
        const url = URL.createObjectURL(blob)
        const win = window.open(url, '_blank', 'noopener,noreferrer')
        if (!win) {
          triggerBlobDownload(blob, filename)
          toast.info('Popup blocked by browser; PDF downloaded instead.')
        }
        setTimeout(() => URL.revokeObjectURL(url), 15000)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'PDF generation failed.')
    } finally {
      setPdfBusy(false)
    }
  }

  const updateQuoteStatus = async (next: 'accepted' | 'rejected') => {
    const { error } = await requireSupabase().rpc('update_quotation_status_tx', { p_doc_id: doc.id, p_next_status: next })
    if (error) return toast.error(error.message)
    void qc.invalidateQueries({ queryKey: dk.documentDetail(doc.id) })
    void qc.invalidateQueries({ queryKey: ['documents'] })
    toast.success(`Marked ${next}.`)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="icon" aria-label="Back">
            <Link to="/bills"><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-xl font-bold">{doc.doc_no || 'DRAFT'}</h1>
              <Badge variant="neutral">{DOC_TYPE_LABELS[doc.doc_type]}</Badge>
              <Badge variant={doc.status === 'cancelled' ? 'danger' : doc.status === 'paid' ? 'success' : 'accent'}>
                {doc.status.replace('_', ' ')}
              </Badge>
            </div>
            <p className="text-xs text-[rgb(var(--fg-muted))]">
              {String(cust.name ?? '')} · {formatDateIN(doc.doc_date)} · POS {doc.place_of_supply_code} · RCM: {doc.is_rcm ? 'Yes' : 'No'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect value={copyLabel} onChange={(e) => setCopyLabel(e.target.value)} className="h-10 w-48 text-xs">
            {copyOptions.map((c) => <option key={c} value={c}>{c}</option>)}
          </NativeSelect>
          <Button size="sm" disabled={pdfBusy} onClick={() => void generatePdf('download')}>
            <Download className="h-4 w-4" />
            PDF
          </Button>
          <Button size="sm" variant="outline" disabled={pdfBusy} onClick={() => void generatePdf('print')}>
            <Printer className="h-4 w-4" />
            Print
          </Button>
          <Button size="sm" variant="outline" disabled={pdfBusy} onClick={() => void generatePdf('share')}>
            <Share2 className="h-4 w-4" />
            Share
          </Button>
        </div>
      </div>

      {doc.status === 'cancelled' ? (
        <AlertBanner variant="danger" title="Cancelled document">
          Reason: {doc.cancel_reason || '—'}. This number is preserved and will never be reused.
        </AlertBanner>
      ) : null}

      {/* Actions toolbar */}
      <div className="flex flex-wrap gap-2">
        {isPayableDoc && doc.status !== 'cancelled' && Number(doc.balance_due) > 0 ? (
          <Button onClick={() => setPayOpen(true)}>
            <CreditCard className="h-4 w-4" />
            Record Payment ({formatINR(doc.balance_due)} due)
          </Button>
        ) : null}
        {(doc.doc_type === 'quotation' || doc.doc_type === 'proforma') && doc.status !== 'converted' && doc.status !== 'cancelled' ? (
          <>
            <Button onClick={() => navigate(`/bills/new?type=invoice&from=${doc.id}`)}>
              <ArrowRightLeft className="h-4 w-4" />
              Convert to Invoice
            </Button>
            <Button variant="outline" onClick={() => void updateQuoteStatus('accepted')}>Mark Accepted</Button>
            <Button variant="outline" onClick={() => void updateQuoteStatus('rejected')}>Mark Rejected</Button>
          </>
        ) : null}
        <Button variant="outline" onClick={() => navigate(`/bills/new?type=${doc.doc_type}&from=${doc.id}`)}>
          <Copy className="h-4 w-4" />
          Duplicate
        </Button>
        {isOwner && isPayableDoc && doc.status !== 'cancelled' ? (
          <>
            <Button variant="outline" onClick={() => navigate(`/bills/new?type=credit_note&source=${doc.id}&from=${doc.id}`)}>
              Issue Credit Note
            </Button>
            <Button variant="outline" onClick={() => navigate(`/bills/new?type=debit_note&source=${doc.id}&from=${doc.id}`)}>
              Issue Debit Note
            </Button>
            <Button variant="destructive" onClick={() => setCancelOpen(true)}>
              <Ban className="h-4 w-4" />
              Cancel Invoice
            </Button>
          </>
        ) : null}
      </div>

      {/* Document Summary Card */}
      <Card>
        <CardHeader><CardTitle>Line Items ({lines.length})</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-sm">
            <thead>
              <tr className="border-b border-[rgb(var(--border))] text-left text-xs text-[rgb(var(--fg-muted))]">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-2">Description</th>
                <th className="py-2 pr-2">HSN/SAC</th>
                <th className="py-2 pr-2 text-right">Qty</th>
                <th className="py-2 pr-2 text-right">Rate</th>
                <th className="py-2 pr-2 text-right">Taxable</th>
                <th className="py-2 pr-2 text-right">GST</th>
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgb(var(--border))]">
              {lines.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 pr-2">{l.line_no}</td>
                  <td className="py-2 pr-2">
                    <p className="font-medium">{l.description}</p>
                    {l.serial_numbers?.length ? <p className="font-mono text-xs text-[rgb(var(--fg-muted))]">S/N: {l.serial_numbers.join(', ')}</p> : null}
                  </td>
                  <td className="py-2 pr-2 font-mono text-xs">{l.hsn_sac || '—'}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{Number(l.quantity)} {l.unit}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{formatINR(l.unit_rate)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{formatINR(l.taxable_value)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums text-xs">
                    {Number(l.gst_rate)}%
                  </td>
                  <td className="py-2 text-right tabular-nums font-semibold">{formatINR(l.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-4 flex flex-col items-end space-y-1 text-sm">
            <p className="tabular-nums">Taxable: <strong>{formatINR(doc.taxable_total)}</strong></p>
            {Number(doc.igst_total) > 0 ? <p className="tabular-nums">IGST: {formatINR(doc.igst_total)}</p> : null}
            {Number(doc.cgst_total) > 0 ? <p className="tabular-nums">CGST: {formatINR(doc.cgst_total)}</p> : null}
            {Number(doc.sgst_total) > 0 ? <p className="tabular-nums">SGST: {formatINR(doc.sgst_total)}</p> : null}
            {Number(doc.utgst_total) > 0 ? <p className="tabular-nums">UTGST: {formatINR(doc.utgst_total)}</p> : null}
            <p className="tabular-nums text-xs text-[rgb(var(--fg-muted))]">Round off: {formatINR(doc.round_off)}</p>
            <p className="text-lg font-bold tabular-nums">Grand Total: {formatINR(doc.grand_total)}</p>
            {isPayableDoc ? (
              <p className="text-xs tabular-nums text-[rgb(var(--fg-muted))]">
                Paid: {formatINR(doc.amount_paid)} · Balance Due: <strong className="text-[rgb(var(--danger))]">{formatINR(doc.balance_due)}</strong>
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Payment Dialog */}
      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent title={`Record Payment — ${doc.doc_no}`}>
          <PaymentForm
            customerId={doc.customer_id!}
            documentId={doc.id}
            maxAmount={doc.balance_due}
            onDone={() => {
              void qc.invalidateQueries({ queryKey: dk.documentDetail(doc.id) })
              void qc.invalidateQueries({ queryKey: ['documents'] })
              void qc.invalidateQueries({ queryKey: dk.payments })
              void qc.invalidateQueries({ queryKey: dk.dashboard })
              setPayOpen(false)
            }}
          />
        </DialogContent>
      </Dialog>

      {/* Owner Cancel Dialog */}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent title={`Cancel ${doc.doc_no}?`} description="The number will never be reused. Goods stock & serials are reversed automatically.">
          {Number(doc.amount_paid) > 0 ? (
            <AlertBanner variant="warning" className="mb-3">
              {formatINR(doc.amount_paid)} payment is already recorded against this bill. Cancelling keeps the payment record intact for refund tracking in the customer ledger.
            </AlertBanner>
          ) : null}
          <CancelForm
            documentId={doc.id}
            onDone={() => {
              void qc.invalidateQueries({ queryKey: dk.documentDetail(doc.id) })
              void qc.invalidateQueries({ queryKey: ['documents'] })
              void qc.invalidateQueries({ queryKey: dk.products })
              setCancelOpen(false)
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}

function PaymentForm({
  customerId,
  documentId,
  maxAmount,
  onDone,
}: {
  customerId: string
  documentId: string
  maxAmount: string
  onDone: () => void
}) {
  const [amount, setAmount] = useState(maxAmount)
  const [mode, setMode] = useState('upi')
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [ref, setRef] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault()
        let amtDec: Decimal
        let maxDec: Decimal
        try {
          amtDec = new Decimal(amount || '0')
          maxDec = new Decimal(maxAmount || '0')
        } catch {
          return toast.error('Enter a valid payment amount.')
        }
        if (amtDec.lte(0)) return toast.error('Payment amount must be greater than zero.')
        const allocDec = Decimal.min(amtDec, maxDec)
        setBusy(true)
        try {
          const { error } = await requireSupabase().rpc('record_payment_tx', {
            p_customer_id: customerId,
            p_payment_date: date,
            p_amount: amtDec.toFixed(2),
            p_mode: mode,
            p_reference_no: ref,
            p_notes: notes,
            p_allocations: [{ document_id: documentId, amount: allocDec.toFixed(2) }],
            p_idempotency_key: crypto.randomUUID(),
          })
          if (error) throw error
          toast.success('Payment recorded.')
          onDone()
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Payment failed.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1"><Label>Amount (₹)</Label><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></div>
        <div className="space-y-1"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>Mode</Label>
          <NativeSelect value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="card">Card</option>
            <option value="cheque">Cheque</option>
          </NativeSelect>
        </div>
        <div className="space-y-1"><Label>UTR / Ref No</Label><Input value={ref} onChange={(e) => setRef(e.target.value)} /></div>
      </div>
      <div className="space-y-1"><Label>Notes</Label><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Saving…' : 'Save payment'}</Button>
    </form>
  )
}

function CancelForm({ documentId, onDone }: { documentId: string; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault()
        if (reason.trim().length < 3) return toast.error('Enter a clear cancellation reason.')
        setBusy(true)
        try {
          const { data, error } = await requireSupabase().functions.invoke('cancel-document', {
            body: { document_id: documentId, reason: reason.trim() },
          })
          if (error || data?.error) throw new Error(await extractFunctionError(error, data))
          toast.success('Document cancelled.')
          onDone()
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Cancel failed.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <div className="space-y-1">
        <Label>Reason for cancellation *</Label>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Wrong GSTIN entered / customer cancelled order" required />
      </div>
      <Button type="submit" variant="destructive" className="w-full" disabled={busy}>
        {busy ? 'Cancelling…' : 'Confirm Cancel'}
      </Button>
    </form>
  )
}
