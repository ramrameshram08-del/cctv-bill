import { useQueryClient } from '@tanstack/react-query'
import Decimal from 'decimal.js'
import { Plus, ScanBarcode, ShieldAlert, Truck } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { BarcodeScannerDialog } from '@/components/common/BarcodeScannerDialog'
import { AlertBanner, EmptyState, ErrorState, LoadingCard } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, Label, NativeSelect } from '@/components/ui/form-controls'
import { Dialog, DialogContent, Switch, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlays'
import { Badge, Card, CardContent } from '@/components/ui/primitives'
import { useAuth } from '@/lib/auth'
import { dk, useProducts, usePurchases, useSuppliers } from '@/lib/data-hooks'
import { validateGstin } from '@/lib/gstin'
import { useBusinessSettings, useIndianStates } from '@/lib/queries'
import { requireSupabase } from '@/lib/supabase'
import { formatDateIN, formatINR } from '@/lib/utils'

export function PurchasesPage() {
  const { isOwner } = useAuth()
  const qc = useQueryClient()
  const bizQ = useBusinessSettings(isOwner)
  const statesQ = useIndianStates(isOwner)
  const suppliersQ = useSuppliers(isOwner)
  const purchasesQ = usePurchases(isOwner)
  const productsQ = useProducts(isOwner)

  const [suppOpen, setSuppOpen] = useState(false)
  const [purOpen, setPurOpen] = useState(false)
  const [adjOpen, setAdjOpen] = useState(false)

  if (!isOwner) {
    return (
      <AlertBanner variant="danger" title="Owner access required">
        <span className="inline-flex items-center gap-1.5">
          <ShieldAlert className="h-4 w-4" />
          Purchases, suppliers, input GST, and stock adjustments are restricted to the Owner in the database.
        </span>
      </AlertBanner>
    )
  }

  const suppliers = suppliersQ.data ?? []
  const purchases = purchasesQ.data ?? []
  const products = productsQ.data ?? []
  const states = statesQ.data ?? []
  const suppMap = new Map(suppliers.map((s) => [s.id, s.name]))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Purchases &amp; Inventory</h1>
          <p className="text-sm text-[rgb(var(--fg-muted))]">Owner-only purchase bills with input GST, suppliers, returns, and stock adjustments.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setAdjOpen(true)}>Adjust stock</Button>
          <Button variant="outline" onClick={() => setSuppOpen(true)}>+ Supplier</Button>
          <Button onClick={() => setPurOpen(true)}><Plus className="h-4 w-4" />Record purchase</Button>
        </div>
      </div>

      <Tabs defaultValue="bills" className="space-y-4">
        <TabsList>
          <TabsTrigger value="bills">Purchase Bills ({purchases.length})</TabsTrigger>
          <TabsTrigger value="suppliers">Suppliers ({suppliers.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="bills">
          {purchasesQ.isLoading ? (
            <LoadingCard lines={4} />
          ) : purchasesQ.isError ? (
            <ErrorState message={purchasesQ.error.message} onRetry={() => void purchasesQ.refetch()} />
          ) : purchases.length === 0 ? (
            <EmptyState icon={<Truck className="h-6 w-6" />} title="No purchases recorded" description="Record supplier bills to update stock, costs, serial numbers, and input GST." />
          ) : (
            <div className="grid gap-2.5">
              {purchases.map((p) => (
                <Card key={p.id}>
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold">{p.bill_no}</span>
                        {p.is_return ? <Badge variant="warning">Return</Badge> : <Badge variant="accent">Purchase</Badge>}
                      </div>
                      <p className="text-sm font-medium">{suppMap.get(p.supplier_id) ?? 'Supplier'}</p>
                      <p className="text-xs text-[rgb(var(--fg-muted))]">{formatDateIN(p.bill_date)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold tabular-nums">{formatINR(p.grand_total)}</p>
                      <p className="text-xs tabular-nums text-[rgb(var(--fg-muted))]">
                        GST: {formatINR(new Decimal(p.cgst_total).add(p.sgst_total).add(p.utgst_total).add(p.igst_total))}
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="suppliers">
          {suppliers.length === 0 ? (
            <EmptyState icon={<Truck className="h-6 w-6" />} title="No suppliers yet" description="Add your CCTV distributors and vendors." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {suppliers.map((s) => (
                <Card key={s.id}>
                  <CardContent className="space-y-1 pt-4">
                    <p className="font-semibold">{s.name}</p>
                    <p className="font-mono text-xs text-[rgb(var(--fg-muted))]">{s.gstin || 'No GSTIN'}</p>
                    <p className="text-xs text-[rgb(var(--fg-muted))]">{s.mobile} {s.city ? `· ${s.city}` : ''}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Add Supplier Dialog */}
      <Dialog open={suppOpen} onOpenChange={setSuppOpen}>
        <DialogContent title="Add Supplier">
          <SupplierForm
            states={states}
            onDone={() => {
              void qc.invalidateQueries({ queryKey: dk.suppliers })
              setSuppOpen(false)
            }}
          />
        </DialogContent>
      </Dialog>

      {/* Record Purchase Dialog */}
      <Dialog open={purOpen} onOpenChange={setPurOpen}>
        <DialogContent className="max-w-2xl" title="Record Purchase Bill / Return">
          <PurchaseForm
            suppliers={suppliers}
            products={products.filter((p) => p.item_kind === 'goods')}
            businessState={bizQ.data?.state_code || '27'}
            states={states}
            onDone={() => {
              void qc.invalidateQueries({ queryKey: dk.purchases })
              void qc.invalidateQueries({ queryKey: dk.products })
              void qc.invalidateQueries({ queryKey: dk.productCosts })
              void qc.invalidateQueries({ queryKey: dk.serials })
              setPurOpen(false)
            }}
          />
        </DialogContent>
      </Dialog>

      {/* Stock Adjustment Dialog */}
      <Dialog open={adjOpen} onOpenChange={setAdjOpen}>
        <DialogContent title="Manual Stock Adjustment">
          <AdjustmentForm
            products={products.filter((p) => p.item_kind === 'goods')}
            onDone={() => {
              void qc.invalidateQueries({ queryKey: dk.products })
              setAdjOpen(false)
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}

function SupplierForm({ states, onDone }: { states: { code: string; name: string }[]; onDone: () => void }) {
  const [name, setName] = useState('')
  const [gstin, setGstin] = useState('')
  const [stateCode, setStateCode] = useState('')
  const [mobile, setMobile] = useState('')
  const [city, setCity] = useState('')
  const [busy, setBusy] = useState(false)

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault()
        const check = validateGstin(gstin)
        if (!check.valid) return toast.error(check.error)
        setBusy(true)
        const { error } = await requireSupabase().from('suppliers').insert({
          name: name.trim(),
          gstin: gstin.trim().toUpperCase(),
          state_code: stateCode || check.stateCode || null,
          mobile: mobile.trim(),
          city: city.trim(),
        })
        setBusy(false)
        if (error) return toast.error(error.message)
        toast.success('Supplier added.')
        onDone()
      }}
    >
      <div className="space-y-1"><Label>Name *</Label><Input value={name} onChange={(e) => setName(e.target.value)} required /></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1"><Label>GSTIN</Label><Input value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} maxLength={15} className="font-mono" /></div>
        <div className="space-y-1">
          <Label>State</Label>
          <NativeSelect value={stateCode} onChange={(e) => setStateCode(e.target.value)}>
            <option value="">Select…</option>
            {states.map((s) => <option key={s.code} value={s.code}>{s.code} — {s.name}</option>)}
          </NativeSelect>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1"><Label>Mobile</Label><Input value={mobile} onChange={(e) => setMobile(e.target.value)} inputMode="tel" /></div>
        <div className="space-y-1"><Label>City</Label><Input value={city} onChange={(e) => setCity(e.target.value)} /></div>
      </div>
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Saving…' : 'Save supplier'}</Button>
    </form>
  )
}

function PurchaseForm({
  suppliers,
  products,
  businessState,
  states,
  onDone,
}: {
  suppliers: { id: string; name: string; state_code: string | null }[]
  products: { id: string; name: string; gst_rate: string; stock_qty: string; unit: string }[]
  businessState: string
  states: { code: string; is_ut_without_legislature: boolean }[]
  onDone: () => void
}) {
  const [supplierId, setSupplierId] = useState('')
  const [billNo, setBillNo] = useState('')
  const [billDate, setBillDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [isReturn, setIsReturn] = useState(false)
  const [productId, setProductId] = useState('')
  const [qty, setQty] = useState('1')
  const [unitCost, setUnitCost] = useState('0')
  const [gstRate, setGstRate] = useState('18')
  const [serialText, setSerialText] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!supplierId || !productId || !billNo.trim()) return toast.error('Select supplier, product, and bill number.')
    const qtyDec = new Decimal(qty || '0')
    const costDec = new Decimal(unitCost || '0')
    const rate = new Decimal(gstRate || '0')
    if (qtyDec.lte(0)) return toast.error('Quantity must be greater than zero.')
    if (costDec.lt(0)) return toast.error('Unit cost cannot be negative.')
    if (rate.lt(0) || rate.gt(100)) return toast.error('GST rate must be between 0 and 100%.')
    const selectedProd = products.find((p) => p.id === productId)
    if (isReturn && selectedProd && qtyDec.gt(selectedProd.stock_qty || '0')) {
      return toast.error(`Cannot return ${qtyDec.toString()} ${selectedProd.unit}: only ${Number(selectedProd.stock_qty)} ${selectedProd.unit} in stock.`)
    }
    const supp = suppliers.find((s) => s.id === supplierId)
    const pos = supp?.state_code || businessState
    const isInter = pos !== businessState
    const isUt = !isInter && Boolean(states.find((s) => s.code === pos)?.is_ut_without_legislature)

    const taxable = qtyDec.mul(costDec).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    const half = rate.div(2)
    const cgst = isInter ? new Decimal(0) : taxable.mul(half).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    const sgst = isInter || isUt ? new Decimal(0) : taxable.mul(half).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    const utgst = !isInter && isUt ? taxable.mul(half).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : new Decimal(0)
    const igst = isInter ? taxable.mul(rate).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : new Decimal(0)
    const rawTotal = taxable.add(cgst).add(sgst).add(utgst).add(igst)
    const grand = rawTotal.toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
    const roundOff = grand.sub(rawTotal)

    setBusy(true)
    const { error } = await requireSupabase().rpc('record_purchase_tx', {
      p_purchase: {
        supplier_id: supplierId,
        bill_no: billNo.trim(),
        bill_date: billDate,
        is_return: isReturn,
        place_of_supply_code: pos,
        taxable_total: taxable.toFixed(2),
        cgst_total: cgst.toFixed(2),
        sgst_total: sgst.toFixed(2),
        utgst_total: utgst.toFixed(2),
        igst_total: igst.toFixed(2),
        round_off: roundOff.toFixed(2),
        grand_total: grand.toFixed(2),
      },
      p_lines: [
        {
          product_id: productId,
          quantity: qty,
          unit_cost: unitCost,
          gst_rate: gstRate,
          taxable_value: taxable.toFixed(2),
          cgst_amount: cgst.toFixed(2),
          sgst_amount: sgst.toFixed(2),
          utgst_amount: utgst.toFixed(2),
          igst_amount: igst.toFixed(2),
          line_total: rawTotal.toFixed(2),
          serial_numbers: serialText.split(',').map((s) => s.trim()).filter(Boolean),
        },
      ],
    })
    setBusy(false)
    if (error) return toast.error(error.message)
    toast.success(isReturn ? 'Purchase return recorded.' : 'Purchase saved & stock updated.')
    onDone()
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>Supplier *</Label>
          <NativeSelect value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
            <option value="">Select…</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </NativeSelect>
        </div>
        <div className="space-y-1"><Label>Supplier Bill No *</Label><Input value={billNo} onChange={(e) => setBillNo(e.target.value)} required /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1"><Label>Bill Date</Label><Input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} /></div>
        <div className="flex items-center justify-between rounded-lg border border-[rgb(var(--border))] px-3 py-2 mt-5">
          <span className="text-xs">Purchase Return?</span>
          <Switch checked={isReturn} onCheckedChange={setIsReturn} />
        </div>
      </div>
      <div className="space-y-1">
        <Label>Product *</Label>
        <NativeSelect
          value={productId}
          onChange={(e) => {
            setProductId(e.target.value)
            const pr = products.find((p) => p.id === e.target.value)
            if (pr) setGstRate(String(Number(pr.gst_rate)))
          }}
          required
        >
          <option value="">Select product…</option>
          {products.map((p) => <option key={p.id} value={p.id}>{p.name} (Stock: {Number(p.stock_qty)} {p.unit})</option>)}
        </NativeSelect>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-1"><Label>Qty</Label><Input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
        <div className="space-y-1"><Label>Unit Cost (excl GST)</Label><Input inputMode="decimal" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} /></div>
        <div className="space-y-1"><Label>GST %</Label><Input inputMode="decimal" value={gstRate} onChange={(e) => setGstRate(e.target.value)} /></div>
      </div>
      <div className="space-y-1">
        <Label>Serial numbers (comma separated)</Label>
        <div className="flex gap-2">
          <Input value={serialText} onChange={(e) => setSerialText(e.target.value)} className="font-mono" placeholder="Scan or type serials…" />
          <Button variant="outline" size="icon" aria-label="Scan barcode" onClick={() => setScanOpen(true)}>
            <ScanBarcode className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Saving…' : 'Save purchase'}</Button>
      <BarcodeScannerDialog
        open={scanOpen}
        onOpenChange={setScanOpen}
        continuous
        title="Scan Purchase Serials"
        description="Point at each box serial barcode to add it to this purchase bill."
        onScan={(code) =>
          setSerialText((prev) => {
            const list = prev.split(',').map((s) => s.trim()).filter(Boolean)
            if (list.some((s) => s.toLowerCase() === code.toLowerCase())) {
              toast.warning(`Serial "${code}" already entered.`)
              return prev
            }
            toast.success(`Added serial: ${code}`)
            return list.length > 0 ? `${list.join(', ')}, ${code}` : code
          })
        }
      />
    </form>
  )
}

function AdjustmentForm({ products, onDone }: { products: { id: string; name: string; stock_qty: string; unit: string }[]; onDone: () => void }) {
  const [productId, setProductId] = useState('')
  const [delta, setDelta] = useState('1')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault()
        const deltaDec = new Decimal(delta || '0')
        if (deltaDec.isZero()) return toast.error('Quantity change cannot be zero.')
        const prod = products.find((p) => p.id === productId)
        if (prod && new Decimal(prod.stock_qty || '0').add(deltaDec).lt(0)) {
          return toast.error(`Stock cannot go below 0 for "${prod.name}" (current: ${Number(prod.stock_qty)} ${prod.unit}).`)
        }
        setBusy(true)
        const { error } = await requireSupabase().rpc('record_stock_adjustment_tx', {
          p_product_id: productId,
          p_qty_delta: deltaDec.toFixed(3),
          p_reason: reason.trim(),
        })
        setBusy(false)
        if (error) return toast.error(error.message)
        toast.success('Stock adjusted.')
        onDone()
      }}
    >
      <div className="space-y-1">
        <Label>Product *</Label>
        <NativeSelect value={productId} onChange={(e) => setProductId(e.target.value)} required>
          <option value="">Select…</option>
          {products.map((p) => <option key={p.id} value={p.id}>{p.name} (Stock: {Number(p.stock_qty)} {p.unit})</option>)}
        </NativeSelect>
      </div>
      <div className="space-y-1"><Label>Qty Change (use - for loss/damage)</Label><Input inputMode="decimal" value={delta} onChange={(e) => setDelta(e.target.value)} required /></div>
      <div className="space-y-1"><Label>Reason *</Label><Input value={reason} onChange={(e) => setReason(e.target.value)} required /></div>
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Saving…' : 'Apply adjustment'}</Button>
    </form>
  )
}
