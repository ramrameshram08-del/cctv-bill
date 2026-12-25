import { pdf } from '@react-pdf/renderer'
import QRCode from 'qrcode'
import type { DocumentLineRecord, DocumentRecord } from '@/lib/domain-types'
import { InvoicePdf } from './InvoicePdf'

export function buildPdfFilename(doc: DocumentRecord): string {
  const num = (doc.doc_no || doc.doc_type).replace(/[^A-Za-z0-9-]+/g, '-')
  const custName = String((doc.customer_snapshot as Record<string, unknown>)?.name ?? 'Customer')
    .replace(/[^A-Za-z0-9]+/g, '')
    .slice(0, 28) || 'Customer'
  return `${num}_${custName}.pdf`
}

export async function generateUpiQrDataUrl(
  upiId: string | undefined,
  payeeName: string | undefined,
  amount: string,
  note: string,
): Promise<string | null> {
  if (!upiId || Number(amount) <= 0) return null
  const params = new URLSearchParams({
    pa: upiId,
    pn: payeeName || 'Business',
    am: Number(amount).toFixed(2),
    cu: 'INR',
    tn: note.slice(0, 40),
  })
  return QRCode.toDataURL(`upi://pay?${params.toString()}`, { margin: 1, width: 180 })
}

export async function createInvoicePdfBlob(args: {
  doc: DocumentRecord
  lines: DocumentLineRecord[]
  copyLabel: string
  logoUrl?: string | null
  signatureUrl?: string | null
}): Promise<Blob> {
  const biz = args.doc.business_snapshot as Record<string, string | undefined>
  const upiQrDataUrl = await generateUpiQrDataUrl(
    biz.upi_id,
    biz.upi_payee_name || biz.trade_name || biz.legal_name,
    args.doc.balance_due,
    args.doc.doc_no || 'Invoice',
  )
  const element = InvoicePdf({ ...args, upiQrDataUrl })
  return pdf(element).toBlob()
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function shareOrDownloadPdf(blob: Blob, filename: string, title: string): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], filename, { type: 'application/pdf' })
  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ title, files: [file] })
      return 'shared'
    } catch {
      // user cancelled or browser fell back
    }
  }
  triggerBlobDownload(blob, filename)
  return 'downloaded'
}
