import { calculateDocumentGst, STANDARD_GST_SLABS, type BillDocType, type DiscountType, type GstLineInput, type SupplyType } from '@gst/index'
import { useQueryClient } from '@tanstack/react-query'
import Decimal from 'decimal.js'
import { Plus, Save, ScanBarcode, Send, Trash2, UserPlus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { BarcodeScannerDialog } from '@/components/common/BarcodeScannerDialog'
import { AlertBanner } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, Label, NativeSelect, Textarea } from '@/components/ui/form-controls'
import { Dialog, DialogContent, Switch } from '@/components/ui/overlays'
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/primitives'
import { useAuth } from '@/lib/auth'
import { dk, useCustomers, useCustomerSites, useKitItems, useProducts, useSerialNumbers } from '@/lib/data-hooks'
import type { Product } from '@/lib/domain-types'
import { useOnlineStatus } from '@/lib/network'
import { deleteOfflineDraft, listOfflineDrafts, saveOfflineDraft } from '@/lib/offline-cache'
import { useBusinessSettings, useIndianStates } from '@/lib/queries'
import { requireSupabase, extractFunctionError } from '@/lib/supabase'
import { DOC_TYPE_LABELS } from '@/lib/types'
import { formatINR } from '@/lib/utils'
import { CustomerForm } from '@/pages/customers/CustomersPage'

interface EditableLine extends GstLineInput {
  key: string
  serialText: string
}

function emptyLine(): EditableLine {
  return {
    key: crypto.randomUUID(),
    productId: null,
    itemKind: 'goods',
    description: '',
    hsnSac: '',
    quantity: '1',
    unit: 'Nos',
    unitRate: '0',
    rateIncludesTax: false,
    lineDiscountType: 'percent',
    lineDiscountValue: '0',
    gstRate: '18',
    warrantyMonths: 0,
    serialNumbers: [],
    serialText: '',
  }
}

function playScanBeep(kind: 'ok' | 'err') {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = kind === 'ok' ? 'sine' : 'square'
    osc.frequency.value = kind === 'ok' ? 880 : 220
    gain.gain.value = 0.08
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + (kind === 'ok' ? 0.08 : 0.14))
    osc.onended = () => {
      void ctx.close()
    }
  } catch {
    // ignore audio restrictions
  }
}

export function DocumentBuilderPage() {
  const { isOwner } = useAuth()
  const online = useOnlineStatus()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [params] = useSearchParams()

  const bizQ = useBusinessSettings()
  const statesQ = useIndianStates()
  const customersQ = useCustomers()
  const sitesQ = useCustomerSites()
  const productsQ = useProducts()
  const kitsQ = useKitItems()
  const serialsQ = useSerialNumbers()

  const initialType = (params.get('type') as BillDocType) || 'invoice'
  const draftIdParam = params.get('draft')
  const fromDocId = params.get('from') // duplicate or convert quote->invoice
  const sourceDocIdParam = params.get('source') // credit/debit note or quote conversion link
  const localDraftKey = params.get('localDraft')

  const [docType, setDocType] = useState<BillDocType>(initialType)
  const [docDate, setDocDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [dueDateOverride, setDueDateOverride] = useState<string | null>(null)
  const [validUntil, setValidUntil] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [siteId, setSiteId] = useState('')
  const [supplyType, setSupplyType] = useState<SupplyType>('installation')
  const [posOverride, setPosOverride] = useState('')
  const [rcmOverride, setRcmOverride] = useState<boolean | null>(null)
  const [billDiscType, setBillDiscType] = useState<DiscountType>('amount')
  const [billDiscValue, setBillDiscValue] = useState('0')
  const [notes, setNotes] = useState('')
  const [termsOverride, setTermsOverride] = useState<string | null>(null)
  const [lines, setLines] = useState<EditableLine[]>([emptyLine()])
  const [restockOnCn, setRestockOnCn] = useState(true)
  const [draftId, setDraftId] = useState<string | null>(draftIdParam)
  const [sourceDocId, setSourceDocId] = useState<string | null>(sourceDocIdParam)
  const [saving, setSaving] = useState(false)
  const [addCustOpen, setAddCustOpen] = useState(false)
  const [scanLineIdx, setScanLineIdx] = useState<number | null>(null)
  const [quickScanOpen, setQuickScanOpen] = useState(false)
  const [scanInput, setScanInput] = useState('')
  const [lastScannedMsg, setLastScannedMsg] = useState<string | null>(null)
  const scanInputRef = useRef<HTMLInputElement | null>(null)
  const [productPickerIdx, setProductPickerIdx] = useState<number | null>(null)
  const [pickerSearch, setPickerSearch] = useState('')
  const idempotencyRef = useRef<string>(crypto.randomUUID())
  const linesRef = useRef<EditableLine[]>(lines)
  useEffect(() => {
    linesRef.current = lines
  })
  const [localId] = useState<string>(() => localDraftKey || `draft-${crypto.randomUUID()}`)

  const biz = bizQ.data
  const states = statesQ.data ?? []
  const customers = customersQ.data ?? []
  const allSites = sitesQ.data ?? []
  const products = productsQ.data ?? []
  const kits = kitsQ.data ?? []
  const serials = serialsQ.data ?? []

  const defaultDueDate = (() => {
    const dt = new Date(`${docDate}T00:00:00`)
    dt.setDate(dt.getDate() + (biz?.default_due_days ?? 7))
    return dt.toISOString().slice(0, 10)
  })()
  const dueDate = dueDateOverride ?? defaultDueDate
  const isRcm = rcmOverride ?? biz?.default_rcm ?? false
  const terms = termsOverride ?? biz?.terms_and_conditions ?? ''

  // Load existing draft, duplicate source, or offline draft
  useEffect(() => {
    if (localDraftKey) {
      void listOfflineDrafts().then((list) => {
        const found = list.find((d) => d.localId === localDraftKey)
        if (!found) return
        const p = found.payload
        setDocType((p.doc_type as BillDocType) || 'invoice')
        setDocDate(String(p.doc_date || docDate))
        if (p.due_date) setDueDateOverride(String(p.due_date))
        if (p.valid_until) setValidUntil(String(p.valid_until))
        setCustomerId(String(p.customer_id || ''))
        setSiteId(String(p.site_id || ''))
        if (p.source_doc_id) setSourceDocId(String(p.source_doc_id))
        if (p.supply_type) setSupplyType(p.supply_type as SupplyType)
        if (p.place_of_supply_code) setPosOverride(String(p.place_of_supply_code))
        if (typeof p.is_rcm === 'boolean') setRcmOverride(p.is_rcm)
        if (p.bill_discount_type) setBillDiscType(p.bill_discount_type as DiscountType)
        if (p.bill_discount_value !== undefined) setBillDiscValue(String(p.bill_discount_value))
        if (p.terms !== undefined) setTermsOverride(String(p.terms))
        setNotes(String(p.notes || ''))
        if (Array.isArray(p.lines) && p.lines.length > 0) {
          setLines(p.lines as EditableLine[])
        }
      })
      return
    }
    const targetId = draftIdParam || fromDocId
    if (!targetId) return
    void (async () => {
      const sb = requireSupabase()
      const [{ data: d }, { data: l }] = await Promise.all([
        sb.from('documents').select('*').eq('id', targetId).single(),
        sb.from('document_lines').select('*').eq('document_id', targetId).order('line_no'),
      ])
      if (!d) return
      if (draftIdParam) setDraftId(d.id)
      if (!params.get('type')) setDocType(d.doc_type as BillDocType)
      setCustomerId(d.customer_id ?? '')
      setSiteId(d.site_id ?? '')
      setSupplyType((d.supply_type as SupplyType) ?? 'installation')
      if (d.place_of_supply_code) setPosOverride(String(d.place_of_supply_code))
      setRcmOverride(Boolean(d.is_rcm))
      setBillDiscType((d.bill_discount_type as DiscountType) ?? 'amount')
      setBillDiscValue(String(d.bill_discount_value ?? '0'))
      setNotes(d.notes ?? '')
      setTermsOverride(d.terms ?? '')
      if (fromDocId && (d.doc_type === 'quotation' || d.doc_type === 'proforma')) {
        setSourceDocId(d.id)
      }
      if (Array.isArray(l) && l.length > 0) {
        setLines(
          l.map((row) => ({
            key: crypto.randomUUID(),
            productId: row.product_id,
            itemKind: row.item_kind as 'goods' | 'service',
            description: row.description,
            hsnSac: row.hsn_sac,
            quantity: String(Number(row.quantity)),
            unit: row.unit,
            unitRate: String(Number(row.unit_rate)),
            rateIncludesTax: Boolean(row.rate_includes_tax),
            lineDiscountType: row.line_discount_type as DiscountType,
            lineDiscountValue: String(Number(row.line_discount_value)),
            gstRate: String(Number(row.gst_rate)),
            warrantyMonths: row.warranty_months ?? 0,
            serialNumbers: Array.isArray(row.serial_numbers) ? row.serial_numbers : [],
            serialText: Array.isArray(row.serial_numbers) ? row.serial_numbers.join(', ') : '',
          })),
        )
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftIdParam, fromDocId, localDraftKey])

  const selectedCustomer = customers.find((c) => c.id === customerId)
  const customerSites = allSites.filter((s) => s.customer_id === customerId)
  const selectedSite = customerSites.find((s) => s.id === siteId)

  const calc = calculateDocumentGst({
    docType,
    docDate,
    business: {
      stateCode: biz?.state_code || '27',
      gstType: biz?.gst_type || 'regular',
      turnoverBand: biz?.turnover_band || 'up_to_5cr',
      rule46CheckMode: biz?.rule46_check_mode || 'total',
      ewayInterstateLimit: String(biz?.eway_interstate_limit || '50000'),
      ewayIntrastateLimit: String(biz?.eway_intrastate_limit || '50000'),
    },
    customer: {
      customerType: selectedCustomer?.customer_type ?? 'b2c',
      name: selectedCustomer?.name ?? '',
      gstin: selectedCustomer?.gstin ?? '',
      billingAddress: selectedCustomer?.billing_address ?? '',
      stateCode: selectedCustomer?.state_code ?? null,
    },
    site: selectedSite ? { address: selectedSite.address, stateCode: selectedSite.state_code } : null,
    supplyType,
    placeOfSupplyOverride: posOverride || null,
    isRcm,
    billDiscountType: billDiscType,
    billDiscountValue: billDiscValue || '0',
    lines: lines.map((l) => ({
      ...l,
      serialNumbers: l.serialText.split(',').map((s) => s.trim()).filter(Boolean),
    })),
  })

  // Stock validation across ALL lines (handles split lines, kits, barcode scans & manual edits)
  const enforcesStock =
    docType === 'invoice' || docType === 'bill_of_supply' || docType === 'delivery_challan'
  const prodMap = new Map(products.map((p) => [p.id, p]))
  const qtyByProduct = new Map<string, Decimal>()
  for (const l of lines) {
    if (l.productId && l.itemKind === 'goods') {
      let q = new Decimal(0)
      try {
        q = new Decimal(l.quantity || '0')
      } catch {
        q = new Decimal(0)
      }
      qtyByProduct.set(l.productId, (qtyByProduct.get(l.productId) ?? new Decimal(0)).add(q))
    }
  }

  const stockErrors: string[] = []
  const stockWarnings: string[] = []
  const overStockProductIds = new Set<string>()
  for (const [pid, totalQty] of qtyByProduct.entries()) {
    const prod = prodMap.get(pid)
    if (!prod) continue
    const available = new Decimal(prod.stock_qty || '0')
    if (totalQty.gt(available)) {
      overStockProductIds.add(pid)
      const msg = `Insufficient stock for "${prod.name}": only ${available.toString()} ${prod.unit} in inventory, but ${totalQty.toString()} ${prod.unit} added on this bill.`
      if (enforcesStock) stockErrors.push(msg)
      else stockWarnings.push(`Note (quote): ${msg}`)
    }
  }

  // Serial duplicate / already-sold checks
  const serialErrors: string[] = []
  if (enforcesStock) {
    const seen = new Set<string>()
    for (const l of lines) {
      if (l.itemKind !== 'goods') continue
      for (const raw of l.serialText.split(',')) {
        const sn = raw.trim()
        if (!sn) continue
        const low = sn.toLowerCase()
        if (seen.has(low)) {
          serialErrors.push(`Serial number "${sn}" is listed more than once on this bill.`)
        }
        seen.add(low)
        const existing = serials.find((s) => s.serial_no.trim().toLowerCase() === low)
        if (existing && existing.status === 'sold') {
          serialErrors.push(`Serial number "${existing.serial_no}" is already marked sold and cannot be billed again.`)
        }
      }
    }
  }

  const allBlockingErrors = [...calc.blockingErrors, ...stockErrors, ...serialErrors]
  const allWarnings = [...calc.warnings, ...stockWarnings]

  const addLine = () => setLines((prev) => [...prev, emptyLine()])

  const isBlankLine = (l: EditableLine) => !l.productId && !l.description.trim() && (l.unitRate === '0' || !l.unitRate)

  const expandKitLines = (kitProd: Product): EditableLine[] => {
    const parts = kits.filter((k) => k.kit_product_id === kitProd.id)
    return parts.map((pt) => {
      const comp = products.find((p) => p.id === pt.component_product_id)
      return {
        key: crypto.randomUUID(),
        productId: comp?.id ?? null,
        itemKind: comp?.item_kind === 'service' ? 'service' : 'goods',
        description: comp?.name ?? 'Kit item',
        hsnSac: comp?.hsn_sac ?? '',
        quantity: String(Number(pt.quantity)),
        unit: comp?.unit ?? 'Nos',
        unitRate: String(Number(comp?.selling_price ?? 0)),
        rateIncludesTax: Boolean(comp?.price_includes_tax),
        lineDiscountType: 'percent',
        lineDiscountValue: '0',
        gstRate: String(Number(comp?.gst_rate ?? 18)),
        warrantyMonths: comp?.warranty_months ?? 0,
        serialNumbers: [],
        serialText: '',
      }
    })
  }

  const productToLine = (prod: Product, serialNo?: string): EditableLine => ({
    key: crypto.randomUUID(),
    productId: prod.id,
    itemKind: prod.item_kind === 'service' ? 'service' : 'goods',
    description: prod.name,
    hsnSac: prod.hsn_sac,
    quantity: '1',
    unit: prod.unit,
    unitRate: String(Number(prod.selling_price)),
    rateIncludesTax: prod.price_includes_tax,
    lineDiscountType: 'percent',
    lineDiscountValue: '0',
    gstRate: String(Number(prod.gst_rate)),
    warrantyMonths: prod.warranty_months,
    serialNumbers: serialNo ? [serialNo] : [],
    serialText: serialNo ?? '',
  })

  const totalQtyForProduct = (currentLines: EditableLine[], pid: string, excludeIdx?: number): Decimal => {
    let sum = new Decimal(0)
    currentLines.forEach((l, i) => {
      if (i === excludeIdx) return
      if (l.productId === pid && l.itemKind === 'goods') {
        try {
          sum = sum.add(l.quantity || '0')
        } catch {
          // ignore partial input
        }
      }
    })
    return sum
  }

  const checkStockAllowance = (currentLines: EditableLine[], prod: Product, addQty: Decimal): string | null => {
    if (!enforcesStock || prod.item_kind !== 'goods') return null
    const avail = new Decimal(prod.stock_qty || '0')
    const current = totalQtyForProduct(currentLines, prod.id)
    const next = current.add(addQty)
    if (next.gt(avail)) {
      if (avail.lte(0)) {
        return `"${prod.name}" is out of stock (0 ${prod.unit} available).`
      }
      return `Only ${avail.toString()} ${prod.unit} of "${prod.name}" in stock (already ${current.toString()} on bill).`
    }
    return null
  }

  // Supermarket-style barcode/serial add-to-bill handler (uses linesRef to avoid stale rapid scans)
  const handleBarcodeAdd = (rawCode: string) => {
    const code = rawCode.trim()
    if (!code) return
    const lower = code.toLowerCase()
    const curLines = linesRef.current

    // 1. Check product barcode / SKU
    const matchedProd = products.find((p) => p.sku && p.sku.trim().toLowerCase() === lower)
    if (matchedProd) {
      if (matchedProd.item_kind === 'kit') {
        const expanded = expandKitLines(matchedProd)
        if (expanded.length > 0) {
          for (const part of expanded) {
            if (!part.productId) continue
            const comp = prodMap.get(part.productId)
            if (comp) {
              const err = checkStockAllowance(curLines, comp, new Decimal(part.quantity || '1'))
              if (err) {
                setLastScannedMsg(err)
                playScanBeep('err')
                toast.error(err)
                return
              }
            }
          }
          const next = curLines.length === 1 && isBlankLine(curLines[0]!) ? expanded : [...curLines, ...expanded]
          linesRef.current = next
          setLines(next)
          const msg = `Added kit: ${matchedProd.name} (${expanded.length} parts)`
          setLastScannedMsg(msg)
          playScanBeep('ok')
          toast.success(msg)
          return
        }
      }

      const stockErr = checkStockAllowance(curLines, matchedProd, new Decimal(1))
      if (stockErr) {
        setLastScannedMsg(stockErr)
        playScanBeep('err')
        toast.error(stockErr)
        return
      }

      const existingIdx = curLines.findIndex((l) => l.productId === matchedProd.id)
      const nextQtyLabel =
        existingIdx >= 0
          ? new Decimal(curLines[existingIdx]!.quantity || '0').add(1).toString()
          : '1'
      const nextLines =
        existingIdx >= 0
          ? curLines.map((l, i) => (i === existingIdx ? { ...l, quantity: nextQtyLabel } : l))
          : curLines.length === 1 && isBlankLine(curLines[0]!)
            ? [productToLine(matchedProd)]
            : [...curLines, productToLine(matchedProd)]
      linesRef.current = nextLines
      setLines(nextLines)
      const msg = `Added: ${matchedProd.name} (qty ${nextQtyLabel}/${Number(matchedProd.stock_qty)})`
      setLastScannedMsg(msg)
      playScanBeep('ok')
      toast.success(msg)
      return
    }

    // 2. Check unique unit serial number (adds linked product + attaches serial!)
    const matchedSerial = serials.find((s) => s.serial_no.trim().toLowerCase() === lower)
    if (matchedSerial) {
      const linkedProd = products.find((p) => p.id === matchedSerial.product_id)
      if (!linkedProd) {
        playScanBeep('err')
        toast.error(`Serial "${code}" found, but its product is unavailable.`)
        return
      }
      if (enforcesStock && matchedSerial.status === 'sold') {
        const msg = `Serial "${matchedSerial.serial_no}" is already sold and cannot be billed again.`
        setLastScannedMsg(msg)
        playScanBeep('err')
        toast.error(msg)
        return
      }
      const alreadyOnBill = curLines.some((l) =>
        l.serialText
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .includes(lower),
      )
      if (alreadyOnBill) {
        const msg = `Serial "${matchedSerial.serial_no}" is already on this bill.`
        setLastScannedMsg(msg)
        playScanBeep('err')
        toast.warning(msg)
        return
      }
      const stockErr = checkStockAllowance(curLines, linkedProd, new Decimal(1))
      if (stockErr) {
        setLastScannedMsg(stockErr)
        playScanBeep('err')
        toast.error(stockErr)
        return
      }
      const existingIdx = curLines.findIndex((l) => l.productId === linkedProd.id)
      const nextLines =
        existingIdx >= 0
          ? curLines.map((l, i) => {
              if (i !== existingIdx) return l
              const nextSerials = l.serialText.trim()
                ? `${l.serialText.trim()}, ${matchedSerial.serial_no}`
                : matchedSerial.serial_no
              return { ...l, quantity: new Decimal(l.quantity || '0').add(1).toString(), serialText: nextSerials }
            })
          : curLines.length === 1 && isBlankLine(curLines[0]!)
            ? [productToLine(linkedProd, matchedSerial.serial_no)]
            : [...curLines, productToLine(linkedProd, matchedSerial.serial_no)]
      linesRef.current = nextLines
      setLines(nextLines)
      const msg = `Added ${linkedProd.name} (S/N ${matchedSerial.serial_no})`
      setLastScannedMsg(msg)
      playScanBeep('ok')
      toast.success(msg)
      return
    }

    const msg = `No product or serial matches "${code}". Add this barcode in Products first.`
    setLastScannedMsg(null)
    playScanBeep('err')
    toast.error(msg)
  }

  const applyProductToLine = (idx: number, prod: Product) => {
    if (prod.item_kind === 'kit') {
      const expanded = expandKitLines(prod)
      if (expanded.length > 0) {
        const baseWithoutTarget = lines.filter((_, i) => i !== idx)
        for (const part of expanded) {
          if (!part.productId) continue
          const comp = prodMap.get(part.productId)
          if (comp) {
            const err = checkStockAllowance(baseWithoutTarget, comp, new Decimal(part.quantity || '1'))
            if (err) {
              toast.error(err)
              return
            }
          }
        }
        setLines((prev) => [...prev.slice(0, idx), ...expanded, ...prev.slice(idx + 1)])
        setProductPickerIdx(null)
        toast.info(`Expanded kit "${prod.name}" into ${expanded.length} editable lines.`)
        return
      }
    }

    if (enforcesStock && prod.item_kind === 'goods' && new Decimal(prod.stock_qty || '0').lte(0)) {
      toast.error(`"${prod.name}" is out of stock (0 ${prod.unit} available).`)
      return
    }

    setLines((prev) =>
      prev.map((l, i) =>
        i === idx
          ? {
              ...l,
              productId: prod.id,
              itemKind: prod.item_kind === 'service' ? 'service' : 'goods',
              description: prod.name,
              hsnSac: prod.hsn_sac,
              unit: prod.unit,
              unitRate: String(Number(prod.selling_price)),
              rateIncludesTax: prod.price_includes_tax,
              gstRate: String(Number(prod.gst_rate)),
              warrantyMonths: prod.warranty_months,
            }
          : l,
      ),
    )
    setProductPickerIdx(null)
  }

  const saveDraft = async () => {
    const payload = {
      doc_type: docType,
      doc_date: docDate,
      due_date: dueDate || null,
      valid_until: validUntil || null,
      customer_id: customerId || null,
      site_id: siteId || null,
      source_doc_id: sourceDocId,
      supply_type: supplyType,
      place_of_supply_code: calc.placeOfSupplyCode || null,
      tax_regime: calc.taxRegime,
      is_rcm: isRcm,
      bill_discount_type: billDiscType,
      bill_discount_value: billDiscValue || '0',
      notes,
      terms,
      lines,
    }
    if (!online) {
      await saveOfflineDraft({ localId: localId, updatedAt: new Date().toISOString(), payload })
      toast.success('Draft saved offline on this device.')
      return
    }
    setSaving(true)
    try {
      const sb = requireSupabase()
      const dbDoc = {
        doc_type: docType,
        status: 'draft',
        doc_date: docDate,
        due_date: dueDate || null,
        valid_until: validUntil || null,
        customer_id: customerId || null,
        site_id: siteId || null,
        source_doc_id: sourceDocId,
        supply_type: supplyType,
        place_of_supply_code: calc.placeOfSupplyCode || null,
        tax_regime: calc.taxRegime,
        is_rcm: isRcm,
        bill_discount_type: billDiscType,
        bill_discount_value: billDiscValue || '0',
        gross_subtotal: calc.grossSubtotal,
        discount_total: calc.discountTotal,
        taxable_total: calc.taxableTotal,
        cgst_total: calc.cgstTotal,
        sgst_total: calc.sgstTotal,
        utgst_total: calc.utgstTotal,
        igst_total: calc.igstTotal,
        tax_total: calc.taxTotal,
        round_off: calc.roundOff,
        grand_total: calc.grandTotal,
        payable_total: calc.payableTotal,
        balance_due: calc.payableTotal,
        customer_snapshot: selectedCustomer ? { name: selectedCustomer.name } : {},
        notes,
        terms,
      }
      const res = draftId
        ? await sb.from('documents').update(dbDoc).eq('id', draftId).select('id').single()
        : await sb.from('documents').insert(dbDoc).select('id').single()
      if (res.error) throw res.error
      const savedId = res.data.id as string
      setDraftId(savedId)
      await sb.from('document_lines').delete().eq('document_id', savedId)
      await sb.from('document_lines').insert(
        calc.lines.map((l) => ({
          document_id: savedId,
          line_no: l.lineNo,
          product_id: l.productId,
          item_kind: l.itemKind,
          description: l.description || 'Item',
          hsn_sac: l.hsnSac,
          quantity: l.quantity,
          unit: l.unit,
          unit_rate: l.unitRate,
          rate_includes_tax: l.rateIncludesTax,
          line_discount_type: l.lineDiscountType,
          line_discount_value: l.lineDiscountValue,
          bill_discount_share: l.billDiscountShare,
          taxable_value: l.taxableValue,
          gst_rate: l.gstRate,
          cgst_rate: l.cgstRate,
          sgst_rate: l.sgstRate,
          utgst_rate: l.utgstRate,
          igst_rate: l.igstRate,
          cgst_amount: l.cgstAmount,
          sgst_amount: l.sgstAmount,
          utgst_amount: l.utgstAmount,
          igst_amount: l.igstAmount,
          line_total: l.lineTotal,
          warranty_months: l.warrantyMonths,
          serial_numbers: l.serialNumbers,
        })),
      )
      await deleteOfflineDraft(localId)
      void qc.invalidateQueries({ queryKey: ['documents'] })
      toast.success('Draft saved.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save draft.')
    } finally {
      setSaving(false)
    }
  }

  const saveDraftRef = useRef(saveDraft)
  useEffect(() => {
    saveDraftRef.current = saveDraft
  })

  // Keyboard shortcuts: Alt+N new bill, Ctrl+S save draft, Ctrl+B focus barcode scanner
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void saveDraftRef.current()
      } else if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        navigate('/bills/new?type=invoice')
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        scanInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])

  const handleFinalise = async () => {
    if (!online) {
      toast.error('Internet is required to finalise so invoice numbers never clash. Save as draft instead.')
      return
    }
    if (!customerId) {
      toast.error('Select or add a customer first.')
      return
    }
    if (allBlockingErrors.length > 0) {
      toast.error(allBlockingErrors[0])
      return
    }
    setSaving(true)
    try {
      const { data, error } = await requireSupabase().functions.invoke('finalize-document', {
        body: {
          draft_id: draftId,
          idempotency_key: idempotencyRef.current,
          doc_type: docType,
          doc_date: docDate,
          due_date: dueDate || null,
          valid_until: validUntil || null,
          customer_id: customerId,
          site_id: siteId || null,
          source_doc_id: sourceDocId,
          supply_type: supplyType,
          place_of_supply_code: posOverride || null,
          is_rcm: isRcm,
          bill_discount_type: billDiscType,
          bill_discount_value: billDiscValue || '0',
          notes,
          terms,
          restock_on_cn: restockOnCn,
          lines: lines.map((l) => ({
            ...l,
            serialNumbers: l.serialText.split(',').map((s) => s.trim()).filter(Boolean),
          })),
        },
      })
      if (error || (data && typeof data === 'object' && 'error' in data && data.error)) {
        throw new Error(await extractFunctionError(error, data))
      }
      await deleteOfflineDraft(localId)
      void qc.invalidateQueries({ queryKey: ['documents'] })
      void qc.invalidateQueries({ queryKey: dk.products })
      void qc.invalidateQueries({ queryKey: dk.serials })
      void qc.invalidateQueries({ queryKey: dk.dashboard })
      toast.success(`Finalised ${data.doc_no}!`)
      navigate(`/bills/${data.id}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Finalise failed.')
    } finally {
      setSaving(false)
    }
  }

  const allowedTypes: BillDocType[] = isOwner
    ? ['invoice', 'bill_of_supply', 'quotation', 'proforma', 'credit_note', 'debit_note', 'delivery_challan']
    : ['invoice', 'bill_of_supply', 'quotation', 'proforma', 'delivery_challan']

  return (
    <div className="space-y-4 pb-24 xl:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{DOC_TYPE_LABELS[docType]} Builder</h1>
          <p className="text-xs text-[rgb(var(--fg-muted))]">
            Shortcut: Ctrl+S saves draft · Alt+N new bill · Server assigns consecutive FY number on Finalise.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <NativeSelect value={docType} onChange={(e) => setDocType(e.target.value as BillDocType)} className="w-44">
            {allowedTypes.map((t) => (
              <option key={t} value={t}>{DOC_TYPE_LABELS[t]}</option>
            ))}
          </NativeSelect>
        </div>
      </div>

      {allBlockingErrors.length > 0 ? (
        <AlertBanner variant="danger" title="Fix before finalising">
          <ul className="list-disc pl-4 text-xs space-y-0.5">
            {allBlockingErrors.map((err, idx) => <li key={idx}>{err}</li>)}
          </ul>
        </AlertBanner>
      ) : null}

      {allWarnings.map((w, idx) => (
        <AlertBanner key={idx} variant="warning">{w}</AlertBanner>
      ))}

      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        {/* Form side */}
        <div className="space-y-4">
          <Card>
            <CardContent className="grid gap-3 pt-5 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1 sm:col-span-2">
                <Label>Customer *</Label>
                <div className="flex gap-2">
                  <NativeSelect
                    value={customerId}
                    onChange={(e) => {
                      setCustomerId(e.target.value)
                      setSiteId('')
                    }}
                  >
                    <option value="">Select customer…</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.gstin ? `(${c.gstin})` : '(Unreg)'}
                      </option>
                    ))}
                  </NativeSelect>
                  <Button variant="outline" size="icon" aria-label="Add customer" onClick={() => setAddCustOpen(true)}>
                    <UserPlus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <Label>Document Date</Label>
                <Input type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Installation Site</Label>
                <NativeSelect value={siteId} onChange={(e) => setSiteId(e.target.value)} disabled={customerSites.length === 0}>
                  <option value="">{customerSites.length ? 'Billing address / choose site' : 'No extra sites'}</option>
                  {customerSites.map((s) => (
                    <option key={s.id} value={s.id}>{s.site_name}</option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label>Supply Type</Label>
                <NativeSelect value={supplyType} onChange={(e) => setSupplyType(e.target.value as SupplyType)}>
                  <option value="installation">Installed at site</option>
                  <option value="counter">Counter sale</option>
                  <option value="delivery">Delivery to address</option>
                  <option value="service">Pure service / AMC</option>
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label>Place of Supply</Label>
                <NativeSelect value={posOverride} onChange={(e) => setPosOverride(e.target.value)}>
                  <option value="">Auto: {calc.placeOfSupplyCode} — {calc.placeOfSupplyName}</option>
                  {states.map((s) => (
                    <option key={s.code} value={s.code}>{s.code} — {s.name}</option>
                  ))}
                </NativeSelect>
              </div>
              {docType === 'quotation' || docType === 'proforma' ? (
                <div className="space-y-1">
                  <Label>Valid Until</Label>
                  <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
                </div>
              ) : (
                <div className="space-y-1">
                  <Label>Due Date</Label>
                  <Input type="date" value={dueDate} onChange={(e) => setDueDateOverride(e.target.value)} />
                </div>
              )}
              <div className="flex items-center justify-between rounded-lg border border-[rgb(var(--border))] px-3 py-2 sm:col-span-2">
                <span className="text-xs font-medium">Reverse Charge (RCM)</span>
                <Switch checked={isRcm} onCheckedChange={setRcmOverride} />
              </div>
              {docType === 'credit_note' ? (
                <div className="flex items-center justify-between rounded-lg border border-[rgb(var(--border))] px-3 py-2">
                  <span className="text-xs font-medium">Restock goods</span>
                  <Switch checked={restockOnCn} onCheckedChange={setRestockOnCn} />
                </div>
              ) : null}
            </CardContent>
          </Card>

          {/* Supermarket-style Barcode / Serial Quick Add */}
          <Card className="border-[rgb(var(--accent))]/40 bg-[rgb(var(--accent-soft))]/25">
            <CardContent className="pt-4 space-y-2">
              <form
                className="flex flex-wrap gap-2 sm:flex-nowrap"
                onSubmit={(e) => {
                  e.preventDefault()
                  handleBarcodeAdd(scanInput)
                  setScanInput('')
                  scanInputRef.current?.focus()
                }}
              >
                <div className="relative flex-1 min-w-[200px]">
                  <ScanBarcode className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[rgb(var(--accent))]" />
                  <Input
                    ref={scanInputRef}
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    placeholder="Scan barcode or serial # (USB gun + Enter)…"
                    className="pl-9 font-mono bg-[rgb(var(--surface))]"
                  />
                </div>
                <Button type="submit" variant="secondary">Add</Button>
                <Button
                  type="button"
                  onClick={() => {
                    setLastScannedMsg(null)
                    setQuickScanOpen(true)
                  }}
                >
                  <ScanBarcode className="h-4 w-4" />
                  Scan to Bill
                </Button>
              </form>
              <p className="text-[11px] text-[rgb(var(--fg-muted))]">
                Scanning an item already on the bill adds <strong>+1 qty</strong>. Scanning a unit serial adds the item and attaches its serial number. Shortcut: <kbd className="rounded bg-[rgb(var(--surface-muted))] px-1">Ctrl+B</kbd>
              </p>
            </CardContent>
          </Card>

          {/* Line items (card layout works smoothly on both 375px and laptop) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Line Items ({lines.length})</h2>
              <Button size="sm" variant="outline" onClick={addLine}>
                <Plus className="h-4 w-4" />
                Add line
              </Button>
            </div>
            {lines.map((line, idx) => {
              const calcLine = calc.lines[idx]
              const linkedProd = line.productId ? prodMap.get(line.productId) : undefined
              const isOverStock = Boolean(linkedProd && overStockProductIds.has(linkedProd.id))
              return (
                <Card key={line.key} className={isOverStock && enforcesStock ? 'border-[rgb(var(--danger))]' : undefined}>
                  <CardContent className="space-y-2.5 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="neutral">#{idx + 1}</Badge>
                        {linkedProd && linkedProd.item_kind === 'goods' ? (
                          <Badge variant={isOverStock && enforcesStock ? 'danger' : Number(linkedProd.stock_qty) <= Number(linkedProd.low_stock_level) ? 'warning' : 'success'}>
                            Stock: {Number(linkedProd.stock_qty)} {linkedProd.unit}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2">
                        <Button size="sm" variant="secondary" onClick={() => { setProductPickerIdx(idx); setPickerSearch('') }}>
                          Pick item / kit
                        </Button>
                        {lines.length > 1 ? (
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label="Remove line"
                            className="h-9 w-9 text-[rgb(var(--danger))]"
                            onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    <Input
                      placeholder="Item or service description (e.g. Labour / Transport)"
                      value={line.description}
                      onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && idx === lines.length - 1) {
                          e.preventDefault()
                          addLine()
                        }
                      }}
                    />

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                      <div className="space-y-0.5">
                        <Label className="text-[11px]">HSN/SAC</Label>
                        <Input value={line.hsnSac} onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, hsnSac: e.target.value.replace(/\D/g, '') } : x)))} className="font-mono" />
                      </div>
                      <div className="space-y-0.5">
                        <Label className="text-[11px]">
                          Qty{linkedProd && linkedProd.item_kind === 'goods' && enforcesStock ? ` (max ${Number(linkedProd.stock_qty)})` : ''}
                        </Label>
                        <Input
                          inputMode="decimal"
                          value={line.quantity}
                          className={isOverStock && enforcesStock ? 'border-[rgb(var(--danger))] focus-visible:ring-[rgb(var(--danger))]' : undefined}
                          onChange={(e) => {
                            const raw = e.target.value
                            if (linkedProd && linkedProd.item_kind === 'goods' && enforcesStock && raw.trim() !== '') {
                              try {
                                const entered = new Decimal(raw)
                                const otherQty = totalQtyForProduct(lines, linkedProd.id, idx)
                                const maxForLine = new Decimal(linkedProd.stock_qty || '0').sub(otherQty)
                                if (entered.gt(maxForLine)) {
                                  toast.error(
                                    `Only ${Number(linkedProd.stock_qty)} ${linkedProd.unit} of "${linkedProd.name}" in stock.`,
                                  )
                                }
                              } catch {
                                // ignore partial typing
                              }
                            }
                            setLines((p) => p.map((x, i) => (i === idx ? { ...x, quantity: raw } : x)))
                          }}
                        />
                        {isOverStock && enforcesStock && linkedProd ? (
                          <p className="text-[10px] font-medium text-[rgb(var(--danger))]">
                            Exceeds stock ({Number(linkedProd.stock_qty)} {linkedProd.unit})
                          </p>
                        ) : null}
                      </div>
                      <div className="space-y-0.5">
                        <Label className="text-[11px]">Rate (₹)</Label>
                        <Input inputMode="decimal" value={line.unitRate} onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, unitRate: e.target.value } : x)))} />
                      </div>
                      <div className="space-y-0.5">
                        <Label className="text-[11px]">Disc (%)</Label>
                        <Input
                          inputMode="decimal"
                          value={line.lineDiscountValue}
                          onChange={(e) =>
                            setLines((p) => p.map((x, i) => (i === idx ? { ...x, lineDiscountType: 'percent', lineDiscountValue: e.target.value } : x)))
                          }
                        />
                      </div>
                      <div className="space-y-0.5">
                        <Label className="text-[11px]">GST %</Label>
                        <NativeSelect
                          value={STANDARD_GST_SLABS.includes(Number(line.gstRate) as 0 | 5 | 18 | 40) ? String(Number(line.gstRate)) : line.gstRate}
                          onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, gstRate: e.target.value } : x)))}
                        >
                          <option value="0">0%</option>
                          <option value="5">5%</option>
                          <option value="18">18%</option>
                          <option value="40">40%</option>
                          <option value="12">12% (custom)</option>
                          <option value="28">28% (custom)</option>
                          <option value="3">3% (custom)</option>
                        </NativeSelect>
                      </div>
                      <div className="flex flex-col justify-end pb-2 text-right">
                        <span className="text-[10px] text-[rgb(var(--fg-muted))]">Line Total</span>
                        <span className="text-sm font-semibold tabular-nums">{formatINR(calcLine?.lineTotal ?? '0')}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={line.rateIncludesTax}
                          onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, rateIncludesTax: e.target.checked } : x)))}
                        />
                        Rate includes GST
                      </label>
                      <NativeSelect
                        value={line.itemKind}
                        onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, itemKind: e.target.value === 'service' ? 'service' : 'goods' } : x)))}
                        className="h-9 w-28 text-xs"
                      >
                        <option value="goods">Goods</option>
                        <option value="service">Service</option>
                      </NativeSelect>
                      {line.itemKind === 'goods' ? (
                        <div className="flex flex-1 min-w-[200px] items-center gap-1.5">
                          <Input
                            placeholder="Serial numbers (comma separated)"
                            value={line.serialText}
                            onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, serialText: e.target.value } : x)))}
                            className="h-9 text-xs font-mono"
                          />
                          <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" aria-label="Scan barcode" onClick={() => setScanLineIdx(idx)}>
                            <ScanBarcode className="h-4 w-4" />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>

          {/* Bill discount & notes */}
          <Card>
            <CardContent className="grid gap-3 pt-5 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Bill-level Discount</Label>
                <div className="flex gap-2">
                  <NativeSelect value={billDiscType} onChange={(e) => setBillDiscType(e.target.value === 'percent' ? 'percent' : 'amount')} className="w-28">
                    <option value="amount">₹</option>
                    <option value="percent">%</option>
                  </NativeSelect>
                  <Input inputMode="decimal" value={billDiscValue} onChange={(e) => setBillDiscValue(e.target.value)} />
                </div>
              </div>
              <div className="space-y-1">
                <Label>Notes (printed on bill)</Label>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Terms</Label>
                <Textarea value={terms} onChange={(e) => setTermsOverride(e.target.value)} rows={2} />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Live Summary / Preview Column */}
        <div className="space-y-4">
          <Card className="xl:sticky xl:top-20">
            <CardHeader>
              <CardTitle className="flex items-center justify-between text-sm">
                <span>{calc.documentTitle}</span>
                <Badge variant="accent">{calc.taxRegime.replace('_', ' ')}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-sm">
              <SummaryRow label="Gross Subtotal" value={formatINR(calc.grossSubtotal)} />
              {Number(calc.discountTotal) > 0 ? <SummaryRow label="Total Discount" value={`−${formatINR(calc.discountTotal)}`} /> : null}
              <SummaryRow label="Taxable Value" value={formatINR(calc.taxableTotal)} />
              {calc.taxRegime === 'inter_state' ? (
                <SummaryRow label="IGST" value={formatINR(calc.igstTotal)} />
              ) : calc.taxRegime === 'intra_ut' ? (
                <>
                  <SummaryRow label="CGST" value={formatINR(calc.cgstTotal)} />
                  <SummaryRow label="UTGST" value={formatINR(calc.utgstTotal)} />
                </>
              ) : calc.taxRegime === 'intra_state' ? (
                <>
                  <SummaryRow label="CGST" value={formatINR(calc.cgstTotal)} />
                  <SummaryRow label="SGST" value={formatINR(calc.sgstTotal)} />
                </>
              ) : null}
              <SummaryRow label="Round Off" value={formatINR(calc.roundOff)} />
              <div className="flex items-center justify-between border-t border-[rgb(var(--border))] pt-2.5 text-lg font-bold">
                <span>Total</span>
                <span className="tabular-nums">{formatINR(calc.grandTotal)}</span>
              </div>
              {calc.isRcm ? (
                <SummaryRow label="Payable (excl. RCM GST)" value={formatINR(calc.payableTotal)} />
              ) : null}

              <div className="grid gap-2 pt-3">
                <Button size="lg" disabled={saving || !online || allBlockingErrors.length > 0} onClick={() => void handleFinalise()}>
                  <Send className="h-4 w-4" />
                  {saving ? 'Saving…' : 'Finalise & Get Number'}
                </Button>
                <Button variant="outline" disabled={saving} onClick={() => void saveDraft()}>
                  <Save className="h-4 w-4" />
                  {online ? 'Save draft' : 'Save offline draft'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Inline Add Customer */}
      <Dialog open={addCustOpen} onOpenChange={setAddCustOpen}>
        <DialogContent title="Quick Add Customer">
          <CustomerForm
            initial={{ customer_type: 'b2c', state_code: biz?.state_code ?? '' }}
            states={states}
            onCancel={() => setAddCustOpen(false)}
            onSaved={(c) => {
              void qc.invalidateQueries({ queryKey: dk.customers })
              setCustomerId(c.id)
              setAddCustOpen(false)
            }}
          />
        </DialogContent>
      </Dialog>

      {/* Product / Kit Picker */}
      <Dialog open={productPickerIdx !== null} onOpenChange={(o) => !o && setProductPickerIdx(null)}>
        <DialogContent title="Pick Product, Service or Kit">
          <div className="space-y-3">
            <Input placeholder="Search name, barcode/SKU, brand, or HSN…" value={pickerSearch} onChange={(e) => setPickerSearch(e.target.value)} autoFocus />
            <div className="max-h-72 space-y-1.5 overflow-y-auto">
              {products
                .filter((p) => {
                  const q = pickerSearch.trim().toLowerCase()
                  if (!q) return true
                  return (
                    p.name.toLowerCase().includes(q) ||
                    p.sku.toLowerCase().includes(q) ||
                    p.brand.toLowerCase().includes(q) ||
                    p.model.toLowerCase().includes(q) ||
                    p.hsn_sac.toLowerCase().includes(q)
                  )
                })
                .map((p) => {
                  const outOfStock = enforcesStock && p.item_kind === 'goods' && Number(p.stock_qty) <= 0
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => productPickerIdx !== null && applyProductToLine(productPickerIdx, p)}
                      className={`flex w-full items-center justify-between rounded-lg border border-[rgb(var(--border))] px-3 py-2.5 text-left text-sm hover:bg-[rgb(var(--surface-muted))] ${outOfStock ? 'opacity-60' : ''}`}
                    >
                      <span>
                        <strong>{p.name}</strong>
                        <span className="block text-xs text-[rgb(var(--fg-muted))]">
                          {p.item_kind} · HSN {p.hsn_sac} · {Number(p.gst_rate)}% GST
                          {p.sku ? ` · Barcode: ${p.sku}` : ''}
                        </span>
                        {p.item_kind === 'goods' ? (
                          <span className={`inline-block mt-0.5 text-[11px] font-medium ${Number(p.stock_qty) <= 0 ? 'text-[rgb(var(--danger))]' : Number(p.stock_qty) <= Number(p.low_stock_level) ? 'text-[rgb(var(--warning))]' : 'text-[rgb(var(--success))]'}`}>
                            {Number(p.stock_qty) <= 0 ? 'Out of stock (0)' : `In stock: ${Number(p.stock_qty)} ${p.unit}`}
                          </span>
                        ) : null}
                      </span>
                      <span className="tabular-nums font-medium">{formatINR(p.selling_price)}</span>
                    </button>
                  )
                })}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Continuous supermarket camera scanner (adds products directly to bill!) */}
      <BarcodeScannerDialog
        open={quickScanOpen}
        onOpenChange={setQuickScanOpen}
        continuous
        title="Scan Items to Bill"
        description="Point at each product barcode or serial number. Items are added automatically (+1 qty on repeat)."
        lastScannedMessage={lastScannedMsg}
        onScan={(code) => handleBarcodeAdd(code)}
      />

      {/* Single-line serial barcode scanner */}
      <BarcodeScannerDialog
        open={scanLineIdx !== null}
        onOpenChange={(o) => !o && setScanLineIdx(null)}
        title="Scan Serial for Line"
        onScan={(code) => {
          if (scanLineIdx === null) return
          setLines((prev) =>
            prev.map((l, i) =>
              i === scanLineIdx
                ? { ...l, serialText: l.serialText.trim() ? `${l.serialText}, ${code}` : code }
                : l,
            ),
          )
          toast.success(`Scanned serial: ${code}`)
        }}
      />
      {/* Mobile sticky total bar (always visible above bottom nav) */}
      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 flex items-center justify-between gap-3 border-t border-[rgb(var(--border))] bg-[rgb(var(--surface))]/95 px-4 py-2.5 shadow-lg backdrop-blur xl:hidden">
        <div>
          <p className="text-[11px] text-[rgb(var(--fg-muted))]">Total ({lines.length} item{lines.length === 1 ? '' : 's'})</p>
          <p className="text-base font-bold tabular-nums">{formatINR(calc.grandTotal)}</p>
        </div>
        <Button disabled={saving || !online || allBlockingErrors.length > 0} onClick={() => void handleFinalise()}>
          <Send className="h-4 w-4" />
          {saving ? 'Saving…' : 'Finalise'}
        </Button>
      </div>
    </div>
  )
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-[rgb(var(--fg-muted))]">{label}</span>
      <span className="tabular-nums font-medium">{value}</span>
    </div>
  )
}
