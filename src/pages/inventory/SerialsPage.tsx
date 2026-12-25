import { ScanBarcode, Search } from 'lucide-react'
import { useState } from 'react'
import { BarcodeScannerDialog } from '@/components/common/BarcodeScannerDialog'
import { EmptyState, ErrorState, LoadingCard } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/form-controls'
import { Badge, Card, CardContent } from '@/components/ui/primitives'
import { useCustomers, useProducts, useSerialNumbers } from '@/lib/data-hooks'
import { formatDateIN } from '@/lib/utils'

export function SerialsPage() {
  const serialsQ = useSerialNumbers()
  const productsQ = useProducts()
  const customersQ = useCustomers()
  const [search, setSearch] = useState('')
  const [scanOpen, setScanOpen] = useState(false)

  const prodMap = new Map((productsQ.data ?? []).map((p) => [p.id, p]))
  const custMap = new Map((customersQ.data ?? []).map((c) => [c.id, c.name]))
  const q = search.trim().toLowerCase()
  const rows = (serialsQ.data ?? []).filter((s) => {
    if (!q) return true
    const prod = prodMap.get(s.product_id)
    const custName = s.customer_id ? (custMap.get(s.customer_id) ?? '') : ''
    return (
      s.serial_no.toLowerCase().includes(q) ||
      (prod?.sku ?? '').toLowerCase().includes(q) ||
      (prod?.name ?? '').toLowerCase().includes(q) ||
      custName.toLowerCase().includes(q)
    )
  })

  if (serialsQ.isLoading) return <LoadingCard lines={5} />
  if (serialsQ.isError) return <ErrorState message={serialsQ.error.message} onRetry={() => void serialsQ.refetch()} />

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Serial Numbers &amp; Warranty</h1>
        <p className="text-sm text-[rgb(var(--fg-muted))]">Track every camera/DVR/HDD serial from purchase to customer and warranty expiry.</p>
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[rgb(var(--fg-muted))]" />
          <Input placeholder="Search serial, barcode/SKU, product, or customer…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 font-mono" />
        </div>
        <Button variant="outline" onClick={() => setScanOpen(true)}>
          <ScanBarcode className="h-4 w-4" />
          Scan
        </Button>
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={<ScanBarcode className="h-6 w-6" />} title="No serial numbers found" description="Serials added in purchases or sales invoices appear here automatically." />
      ) : (
        <div className="grid gap-2.5 md:grid-cols-2">
          {rows.map((s) => {
            const expired = s.warranty_expires_at ? new Date(`${s.warranty_expires_at}T00:00:00`) < new Date() : false
            return (
              <Card key={s.id}>
                <CardContent className="space-y-1 pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold">{s.serial_no}</span>
                    <Badge variant={s.status === 'sold' ? 'accent' : s.status === 'in_stock' ? 'success' : 'warning'}>
                      {s.status.replace('_', ' ')}
                    </Badge>
                  </div>
                  <p className="text-sm">
                    {prodMap.get(s.product_id)?.name ?? 'Product'}
                    {prodMap.get(s.product_id)?.sku ? (
                      <span className="ml-2 font-mono text-xs text-[rgb(var(--fg-muted))]">({prodMap.get(s.product_id)?.sku})</span>
                    ) : null}
                  </p>
                  {s.customer_id ? <p className="text-xs text-[rgb(var(--fg-muted))]">Customer: {custMap.get(s.customer_id) ?? '—'}</p> : null}
                  {s.warranty_expires_at ? (
                    <p className={`text-xs font-medium ${expired ? 'text-[rgb(var(--danger))]' : 'text-[rgb(var(--success))]'}`}>
                      Warranty {expired ? 'expired' : 'valid till'} {formatDateIN(s.warranty_expires_at)}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <BarcodeScannerDialog open={scanOpen} onOpenChange={setScanOpen} onScan={(code) => setSearch(code)} />
    </div>
  )
}
