import { useQueryClient } from '@tanstack/react-query'
import { Download, Package, Pencil, Plus, ScanBarcode, Search, Upload } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { BarcodeScannerDialog } from '@/components/common/BarcodeScannerDialog'
import { AlertBanner, EmptyState, ErrorState, LoadingCard } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, Label, NativeSelect } from '@/components/ui/form-controls'
import { Dialog, DialogContent, Switch } from '@/components/ui/overlays'
import { Badge, Card, CardContent } from '@/components/ui/primitives'
import { useAuth } from '@/lib/auth'
import { dk, useKitItems, useProductCosts, useProducts } from '@/lib/data-hooks'
import type { Product, ProductCategory, ProductUnit } from '@/lib/domain-types'
import { exportCsv, exportExcel, parseImportFile } from '@/lib/export'
import { useHsnSacCodes } from '@/lib/queries'
import { requireSupabase } from '@/lib/supabase'
import { formatINR } from '@/lib/utils'

const CATEGORIES: { value: ProductCategory; label: string }[] = [
  { value: 'camera', label: 'Camera' },
  { value: 'dvr_nvr', label: 'DVR / NVR' },
  { value: 'hard_disk', label: 'Hard Disk' },
  { value: 'cable', label: 'Cable' },
  { value: 'power_supply', label: 'Power Supply' },
  { value: 'monitor', label: 'Monitor' },
  { value: 'accessory', label: 'Accessory' },
  { value: 'installation', label: 'Installation' },
  { value: 'amc', label: 'AMC' },
  { value: 'kit', label: 'Package / Kit' },
  { value: 'other', label: 'Other' },
]

const UNITS: ProductUnit[] = ['Nos', 'Mtr', 'Box', 'Job', 'Set', 'Pair', 'Kg']

export function ProductsPage() {
  const { isOwner } = useAuth()
  const qc = useQueryClient()
  const productsQ = useProducts()
  const costsQ = useProductCosts(isOwner)
  const kitsQ = useKitItems()
  const hsnQ = useHsnSacCodes()

  const [search, setSearch] = useState('')
  const [catFilter, setCatFilter] = useState('all')
  const [editing, setEditing] = useState<Partial<Product> | null>(null)
  const [importing, setImporting] = useState(false)
  const [searchScanOpen, setSearchScanOpen] = useState(false)

  const products = productsQ.data ?? []
  const costMap = new Map((costsQ.data ?? []).map((c) => [c.product_id, c.purchase_price]))
  const kits = kitsQ.data ?? []

  const filtered = products.filter((p) => {
    if (catFilter !== 'all' && p.category !== catFilter) return false
    const q = search.trim().toLowerCase()
    if (!q) return true
    return (
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      p.brand.toLowerCase().includes(q) ||
      p.model.toLowerCase().includes(q) ||
      p.hsn_sac.toLowerCase().includes(q)
    )
  })

  const handleExport = (kind: 'csv' | 'xlsx') => {
    const headers = [
      'Name', 'Barcode / SKU', 'Kind', 'Category', 'Brand', 'Model', 'HSN/SAC', 'Unit',
      'Selling Price', 'Price Incl Tax', 'GST %', 'Stock', 'Low Stock',
      'Track Serial', 'Warranty Months', ...(isOwner ? ['Purchase Price'] : []),
    ]
    const rows = filtered.map((p) => [
      p.name, p.sku, p.item_kind, p.category, p.brand, p.model, p.hsn_sac, p.unit,
      p.selling_price, p.price_includes_tax ? 'Yes' : 'No', p.gst_rate, p.stock_qty, p.low_stock_level,
      p.track_serial ? 'Yes' : 'No', p.warranty_months,
      ...(isOwner ? [costMap.get(p.id) ?? ''] : []),
    ])
    if (kind === 'csv') exportCsv('products.csv', headers, rows)
    else void exportExcel('products.xlsx', [{ name: 'Products', headers, rows }])
  }

  const handleImport = async (file: File | undefined) => {
    if (!file || !isOwner) return
    setImporting(true)
    try {
      const rows = await parseImportFile(file)
      if (rows.length === 0) throw new Error('File has no rows.')
      const sb = requireSupabase()
      let ok = 0
      let skipped = 0
      let firstErr = ''
      for (const r of rows) {
        const name = (r.name || '').trim()
        if (!name) { skipped++; continue }
        const rawCat = (r.category || 'other').toLowerCase()
        const validCat = CATEGORIES.some((c) => c.value === rawCat) ? rawCat : 'other'
        const rawKind = (r.kind || r.item_kind || 'goods').toLowerCase()
        const itemKind = rawKind === 'service' || rawKind === 'kit' ? rawKind : 'goods'
        const rawUnit = r.unit || 'Nos'
        const unit = UNITS.includes(rawUnit as ProductUnit) ? rawUnit : 'Nos'
        const { data: prod, error } = await sb
          .from('products')
          .insert({
            name,
            sku: (r['barcode / sku'] || r.barcode || r.sku || '').trim(),
            item_kind: itemKind,
            category: validCat,
            brand: r.brand || '',
            model: r.model || '',
            hsn_sac: (r['hsn/sac'] || r.hsn_sac || r.hsn || '').replace(/\D/g, ''),
            unit,
            selling_price: r['selling price'] || r.selling_price || '0',
            price_includes_tax: (r['price incl tax'] || r.price_includes_tax || '').toLowerCase() === 'yes',
            gst_rate: r['gst %'] || r.gst_rate || '18',
            stock_qty: r.stock || r.stock_qty || '0',
            low_stock_level: r['low stock'] || r.low_stock_level || '0',
            track_serial: (r['track serial'] || r.track_serial || '').toLowerCase() === 'yes',
            warranty_months: Number(r['warranty months'] || r.warranty_months || 0) || 0,
          })
          .select('id')
          .single()
        if (error) {
          skipped++
          if (!firstErr) firstErr = `${name}: ${error.message}`
          continue
        }
        const cost = r['purchase price'] || r.purchase_price
        if (cost && prod?.id) {
          await sb.from('product_costs').upsert({ product_id: prod.id, purchase_price: cost })
        }
        ok++
      }
      void qc.invalidateQueries({ queryKey: dk.products })
      void qc.invalidateQueries({ queryKey: dk.productCosts })
      if (skipped > 0) {
        toast.warning(`Imported ${ok}, skipped ${skipped}.${firstErr ? ` First error: ${firstErr}` : ''}`)
      } else {
        toast.success(`Imported ${ok} item(s).`)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Import failed.')
    } finally {
      setImporting(false)
    }
  }

  if (productsQ.isLoading) return <LoadingCard lines={5} />
  if (productsQ.isError) return <ErrorState message={productsQ.error.message} onRetry={() => void productsQ.refetch()} />

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Products &amp; Services</h1>
          <p className="text-sm text-[rgb(var(--fg-muted))]">
            CCTV hardware, services, packages/kits, GST rates, and serial tracking.
            {!isOwner ? ' Purchase prices are hidden for Staff accounts.' : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => handleExport('csv')}>
            <Download className="h-4 w-4" />
            CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleExport('xlsx')}>
            <Download className="h-4 w-4" />
            Excel
          </Button>
          {isOwner ? (
            <>
              <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-[rgb(var(--border))] bg-[rgb(var(--surface))] px-3 text-xs font-medium hover:bg-[rgb(var(--surface-muted))]">
                <Upload className="h-4 w-4" />
                {importing ? 'Importing…' : 'Import CSV/XLSX'}
                <input
                  type="file"
                  accept=".csv,.xlsx"
                  className="sr-only"
                  disabled={importing}
                  onChange={(e) => {
                    void handleImport(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
              </label>
              <Button
                onClick={() =>
                  setEditing({
                    item_kind: 'goods',
                    category: 'camera',
                    name: '',
                    sku: '',
                    brand: '',
                    model: '',
                    hsn_sac: '8525',
                    unit: 'Nos',
                    selling_price: '0',
                    price_includes_tax: false,
                    gst_rate: '18',
                    stock_qty: '0',
                    low_stock_level: '2',
                    track_serial: true,
                    warranty_months: 12,
                  })
                }
              >
                <Plus className="h-4 w-4" />
                Add item
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[rgb(var(--fg-muted))]" />
          <Input placeholder="Search name, barcode/SKU, brand, model, HSN/SAC…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Button variant="outline" onClick={() => setSearchScanOpen(true)}>
          <ScanBarcode className="h-4 w-4" />
          Scan
        </Button>
        <NativeSelect value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="w-44">
          <option value="all">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </NativeSelect>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Package className="h-6 w-6" />}
          title="No products or services yet"
          description={isOwner ? 'Add cameras, DVRs, cables, installation/AMC services, or import a CSV/Excel sheet.' : 'Ask the owner to add catalogue items.'}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filtered.map((p) => {
            const isLow = p.item_kind === 'goods' && Number(p.stock_qty) <= Number(p.low_stock_level)
            const cost = costMap.get(p.id)
            const kitCount = kits.filter((k) => k.kit_product_id === p.id).length
            return (
              <Card key={p.id}>
                <CardContent className="flex items-start justify-between gap-3 pt-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-semibold">{p.name}</p>
                      <Badge variant="neutral">{p.item_kind}</Badge>
                      <Badge variant="accent">{Number(p.gst_rate)}% GST</Badge>
                      {isLow ? <Badge variant="danger">Low stock</Badge> : null}
                      {p.item_kind === 'kit' ? <Badge variant="warning">{kitCount} parts</Badge> : null}
                    </div>
                    <p className="text-xs text-[rgb(var(--fg-muted))]">
                      {[p.brand, p.model].filter(Boolean).join(' · ') || p.category} · HSN/SAC <span className="font-mono">{p.hsn_sac || '—'}</span>
                      {p.sku ? (
                        <>
                          {' '}· Barcode: <span className="font-mono font-medium text-[rgb(var(--fg))]">{p.sku}</span>
                        </>
                      ) : null}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 text-xs pt-0.5">
                      <span className="tabular-nums font-medium">
                        Sell: {formatINR(p.selling_price)}/{p.unit} {p.price_includes_tax ? '(incl. tax)' : '+ GST'}
                      </span>
                      {isOwner && cost !== undefined ? (
                        <span className="tabular-nums text-[rgb(var(--fg-muted))]">Cost: {formatINR(cost)}</span>
                      ) : null}
                      {p.item_kind === 'goods' ? (
                        <span className="tabular-nums">Stock: {Number(p.stock_qty)} {p.unit}</span>
                      ) : null}
                    </div>
                  </div>
                  {isOwner ? (
                    <Button variant="outline" size="icon" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-2xl" title={editing?.id ? 'Edit Item' : 'Add Product / Service / Kit'}>
          {editing ? (
            <ProductForm
              initial={editing}
              initialCost={editing.id ? costMap.get(editing.id) ?? '' : ''}
              allProducts={products}
              existingKitItems={editing.id ? kits.filter((k) => k.kit_product_id === editing.id) : []}
              hsnCodes={hsnQ.data ?? []}
              onCancel={() => setEditing(null)}
              onSaved={() => {
                void qc.invalidateQueries({ queryKey: dk.products })
                void qc.invalidateQueries({ queryKey: dk.productCosts })
                void qc.invalidateQueries({ queryKey: dk.kitItems })
                setEditing(null)
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <BarcodeScannerDialog
        open={searchScanOpen}
        onOpenChange={setSearchScanOpen}
        onScan={(code) => setSearch(code)}
      />
    </div>
  )
}

export function ProductForm({
  initial,
  initialCost,
  allProducts,
  existingKitItems,
  hsnCodes,
  onCancel,
  onSaved,
}: {
  initial: Partial<Product>
  initialCost: string
  allProducts: Product[]
  existingKitItems: { component_product_id: string; quantity: string }[]
  hsnCodes: { code: string; category: string; default_gst_rate: string }[]
  onCancel: () => void
  onSaved: (product: Product) => void
}) {
  const [itemKind, setItemKind] = useState<'goods' | 'service' | 'kit'>(initial.item_kind ?? 'goods')
  const [category, setCategory] = useState<ProductCategory>(initial.category ?? 'camera')
  const [name, setName] = useState(initial.name ?? '')
  const [sku, setSku] = useState(initial.sku ?? '')
  const [scanOpen, setScanOpen] = useState(false)
  const [brand, setBrand] = useState(initial.brand ?? '')
  const [model, setModel] = useState(initial.model ?? '')
  const [hsnSac, setHsnSac] = useState(initial.hsn_sac ?? '')
  const [unit, setUnit] = useState<ProductUnit>(initial.unit ?? 'Nos')
  const [sellingPrice, setSellingPrice] = useState(String(initial.selling_price ?? '0'))
  const [purchasePrice, setPurchasePrice] = useState(initialCost)
  const [priceInclTax, setPriceInclTax] = useState(Boolean(initial.price_includes_tax))
  const [gstRate, setGstRate] = useState(String(Number(initial.gst_rate ?? 18)))
  const [customRate, setCustomRate] = useState(!['0', '5', '18', '40'].includes(String(Number(initial.gst_rate ?? 18))))
  const [stockQty, setStockQty] = useState(String(initial.stock_qty ?? '0'))
  const [lowStock, setLowStock] = useState(String(initial.low_stock_level ?? '2'))
  const [trackSerial, setTrackSerial] = useState(Boolean(initial.track_serial))
  const [warrantyMonths, setWarrantyMonths] = useState(String(initial.warranty_months ?? 12))
  const [kitLines, setKitLines] = useState<{ component_product_id: string; quantity: string }[]>(existingKitItems)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setErr('Item name is required.')
    const cleanSku = sku.trim()
    if (cleanSku) {
      const dup = allProducts.find(
        (p) => p.id !== initial.id && p.sku && p.sku.trim().toLowerCase() === cleanSku.toLowerCase(),
      )
      if (dup) {
        return setErr(`Barcode/SKU "${cleanSku}" is already used by "${dup.name}". Use a unique barcode.`)
      }
    }
    const numSell = Number(sellingPrice)
    const numCost = purchasePrice === '' ? 0 : Number(purchasePrice)
    const numGst = Number(gstRate)
    const numStock = Number(stockQty)
    const numLow = Number(lowStock)
    const numWar = Number(warrantyMonths)
    if (Number.isNaN(numSell) || numSell < 0) return setErr('Selling price cannot be negative.')
    if (Number.isNaN(numCost) || numCost < 0) return setErr('Purchase price cannot be negative.')
    if (Number.isNaN(numGst) || numGst < 0 || numGst > 100) return setErr('GST rate must be between 0 and 100%.')
    if (itemKind === 'goods' && (Number.isNaN(numStock) || numStock < 0)) return setErr('Stock quantity cannot be negative.')
    if (itemKind === 'goods' && (Number.isNaN(numLow) || numLow < 0)) return setErr('Low-stock alert cannot be negative.')
    if (Number.isNaN(numWar) || numWar < 0 || numWar > 120) return setErr('Warranty must be 0 to 120 months.')
    setErr(null)
    setSaving(true)
    try {
      const sb = requireSupabase()
      const payload = {
        item_kind: itemKind,
        category,
        name: name.trim(),
        sku: sku.trim(),
        brand: brand.trim(),
        model: model.trim(),
        hsn_sac: hsnSac.replace(/\D/g, ''),
        unit,
        selling_price: sellingPrice || '0',
        price_includes_tax: priceInclTax,
        gst_rate: gstRate || '18',
        stock_qty: itemKind === 'goods' ? stockQty || '0' : '0',
        low_stock_level: itemKind === 'goods' ? lowStock || '0' : '0',
        track_serial: itemKind === 'goods' ? trackSerial : false,
        warranty_months: Number(warrantyMonths) || 0,
      }
      const res = initial.id
        ? await sb.from('products').update(payload).eq('id', initial.id).select('*').single()
        : await sb.from('products').insert(payload).select('*').single()
      if (res.error) throw res.error
      const saved = res.data as Product

      if (purchasePrice !== '') {
        const costRes = await sb
          .from('product_costs')
          .upsert({ product_id: saved.id, purchase_price: purchasePrice || '0', purchase_includes_tax: false })
        if (costRes.error) throw costRes.error
      }

      if (itemKind === 'kit') {
        await sb.from('product_kit_items').delete().eq('kit_product_id', saved.id)
        const validParts = kitLines.filter((k) => k.component_product_id && Number(k.quantity) > 0)
        if (validParts.length > 0) {
          const kitRes = await sb.from('product_kit_items').insert(
            validParts.map((k) => ({
              kit_product_id: saved.id,
              component_product_id: k.component_product_id,
              quantity: k.quantity,
            })),
          )
          if (kitRes.error) throw kitRes.error
        }
      }

      toast.success(initial.id ? 'Item updated.' : 'Item added.')
      onSaved(saved)
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Could not save item.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
      {err ? <AlertBanner variant="danger">{err}</AlertBanner> : null}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label>Kind</Label>
          <NativeSelect value={itemKind} onChange={(e) => setItemKind(e.target.value as 'goods' | 'service' | 'kit')}>
            <option value="goods">Goods</option>
            <option value="service">Service</option>
            <option value="kit">Package / Kit</option>
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label>Category</Label>
          <NativeSelect
            value={category}
            onChange={(e) => {
              const c = e.target.value as ProductCategory
              setCategory(c)
              const suggested = hsnCodes.find((h) => h.category === c)
              if (suggested && !hsnSac) setHsnSac(suggested.code)
            }}
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label>Unit</Label>
          <NativeSelect value={unit} onChange={(e) => setUnit(e.target.value as ProductUnit)}>
            {UNITS.map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="space-y-1">
        <Label>Item Name *</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hikvision 2MP Dome Camera" required />
      </div>
      <div className="space-y-1">
        <Label>Product Barcode / SKU</Label>
        <div className="flex gap-2">
          <Input
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            className="font-mono"
            placeholder="Scan or enter barcode / SKU"
          />
          <Button variant="outline" size="icon" aria-label="Scan product barcode" onClick={() => setScanOpen(true)}>
            <ScanBarcode className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="space-y-1"><Label>Brand</Label><Input value={brand} onChange={(e) => setBrand(e.target.value)} /></div>
        <div className="space-y-1"><Label>Model</Label><Input value={model} onChange={(e) => setModel(e.target.value)} /></div>
        <div className="space-y-1"><Label>HSN / SAC</Label><Input value={hsnSac} onChange={(e) => setHsnSac(e.target.value.replace(/\D/g, ''))} className="font-mono" placeholder="Confirm w/ CA" /></div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="space-y-1"><Label>Selling Price (₹)</Label><Input value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} inputMode="decimal" /></div>
        <div className="space-y-1"><Label>Purchase Price (Owner only)</Label><Input value={purchasePrice} onChange={(e) => setPurchasePrice(e.target.value)} inputMode="decimal" /></div>
        <div className="space-y-1">
          <Label>GST Rate %</Label>
          {customRate ? (
            <div className="flex gap-1">
              <Input value={gstRate} onChange={(e) => setGstRate(e.target.value)} inputMode="decimal" />
              <Button variant="ghost" size="sm" onClick={() => { setCustomRate(false); setGstRate('18') }}>Slabs</Button>
            </div>
          ) : (
            <NativeSelect
              value={gstRate}
              onChange={(e) => {
                if (e.target.value === 'custom') setCustomRate(true)
                else setGstRate(e.target.value)
              }}
            >
              <option value="0">0%</option>
              <option value="5">5%</option>
              <option value="18">18%</option>
              <option value="40">40%</option>
              <option value="custom">Custom (e.g. 12, 28, 3)</option>
            </NativeSelect>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {itemKind === 'goods' ? (
          <>
            <div className="space-y-1"><Label>Opening / Stock Qty</Label><Input value={stockQty} onChange={(e) => setStockQty(e.target.value)} inputMode="decimal" /></div>
            <div className="space-y-1"><Label>Low-stock alert</Label><Input value={lowStock} onChange={(e) => setLowStock(e.target.value)} inputMode="decimal" /></div>
          </>
        ) : null}
        <div className="space-y-1"><Label>Warranty (months)</Label><Input value={warrantyMonths} onChange={(e) => setWarrantyMonths(e.target.value)} inputMode="numeric" /></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-center justify-between rounded-lg border border-[rgb(var(--border))] p-3">
          <span className="text-sm">Selling price includes GST</span>
          <Switch checked={priceInclTax} onCheckedChange={setPriceInclTax} />
        </div>
        {itemKind === 'goods' ? (
          <div className="flex items-center justify-between rounded-lg border border-[rgb(var(--border))] p-3">
            <span className="text-sm">Track serial numbers</span>
            <Switch checked={trackSerial} onCheckedChange={setTrackSerial} />
          </div>
        ) : null}
      </div>

      {itemKind === 'kit' ? (
        <div className="space-y-2 rounded-lg border border-[rgb(var(--border))] p-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">Kit Components (expands on bill)</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setKitLines((prev) => [...prev, { component_product_id: '', quantity: '1' }])}
            >
              <Plus className="h-3.5 w-3.5" />
              Add part
            </Button>
          </div>
          {kitLines.map((kl, idx) => (
            <div key={idx} className="grid grid-cols-[1fr_90px_auto] gap-2">
              <NativeSelect
                value={kl.component_product_id}
                onChange={(e) =>
                  setKitLines((prev) => prev.map((x, i) => (i === idx ? { ...x, component_product_id: e.target.value } : x)))
                }
              >
                <option value="">Select component…</option>
                {allProducts
                  .filter((p) => p.item_kind !== 'kit' && p.id !== initial.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
              </NativeSelect>
              <Input
                value={kl.quantity}
                inputMode="decimal"
                onChange={(e) =>
                  setKitLines((prev) => prev.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)))
                }
              />
              <Button variant="ghost" size="sm" onClick={() => setKitLines((prev) => prev.filter((_, i) => i !== idx))}>
                Remove
              </Button>
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex justify-end gap-2 pt-2">
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save item'}</Button>
      </div>
      <BarcodeScannerDialog
        open={scanOpen}
        onOpenChange={setScanOpen}
        onScan={(code) => {
          setSku(code)
          toast.success(`Scanned barcode: ${code}`)
        }}
      />
    </form>
  )
}
