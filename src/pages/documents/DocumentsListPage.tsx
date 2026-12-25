import { FileText, Plus, Search, WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { EmptyState, ErrorState, LoadingCard } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, NativeSelect } from '@/components/ui/form-controls'
import { Badge, Card, CardContent } from '@/components/ui/primitives'
import { useAuth } from '@/lib/auth'
import { useDocuments } from '@/lib/data-hooks'
import { deleteOfflineDraft, listOfflineDrafts, type OfflineDraft } from '@/lib/offline-cache'
import { DOC_TYPE_LABELS } from '@/lib/types'
import { formatDateIN, formatINR } from '@/lib/utils'

const DOC_TABS = [
  { key: 'all', label: 'All' },
  { key: 'invoice', label: 'Invoices' },
  { key: 'bill_of_supply', label: 'Bill of Supply' },
  { key: 'quotation', label: 'Quotations' },
  { key: 'proforma', label: 'Proforma' },
  { key: 'credit_note', label: 'Credit Notes' },
  { key: 'debit_note', label: 'Debit Notes' },
  { key: 'delivery_challan', label: 'Challans' },
]

function statusVariant(status: string): 'neutral' | 'accent' | 'success' | 'warning' | 'danger' {
  if (status === 'paid' || status === 'accepted' || status === 'converted') return 'success'
  if (status === 'partly_paid' || status === 'overdue') return 'warning'
  if (status === 'cancelled' || status === 'rejected') return 'danger'
  if (status === 'unpaid' || status === 'issued') return 'accent'
  return 'neutral'
}

export function DocumentsListPage() {
  const { isOwner } = useAuth()
  const [params, setParams] = useSearchParams()
  const activeType = params.get('type') ?? 'all'
  const [statusFilter, setStatusFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [offlineDrafts, setOfflineDrafts] = useState<OfflineDraft[]>([])

  const docsQ = useDocuments(activeType === 'all' ? undefined : activeType)

  useEffect(() => {
    void listOfflineDrafts().then(setOfflineDrafts)
  }, [])

  const docs = docsQ.data ?? []
  const filtered = docs.filter((d) => {
    if (statusFilter !== 'all' && d.status !== statusFilter) return false
    const q = search.trim().toLowerCase()
    if (!q) return true
    const custName = String((d.customer_snapshot as Record<string, unknown>)?.name ?? '').toLowerCase()
    return (
      (d.doc_no ?? '').toLowerCase().includes(q) ||
      custName.includes(q) ||
      d.notes.toLowerCase().includes(q)
    )
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Bills &amp; Documents</h1>
          <p className="text-sm text-[rgb(var(--fg-muted))]">
            Tax Invoices, Bills of Supply, Quotations, Proforma, Credit/Debit Notes, and Delivery Challans.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/bills/new?type=invoice">
              <Plus className="h-4 w-4" />
              New Invoice
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/bills/new?type=quotation">Quote</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/bills/new?type=delivery_challan">Challan</Link>
          </Button>
          {isOwner ? (
            <>
              <Button asChild variant="outline" size="sm">
                <Link to="/bills/new?type=credit_note">+ CN</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/bills/new?type=debit_note">+ DN</Link>
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {/* Type filter pills */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {DOC_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setParams(t.key === 'all' ? {} : { type: t.key })}
            className={`h-9 shrink-0 rounded-full px-3.5 text-xs font-medium transition-colors ${
              activeType === t.key
                ? 'bg-[rgb(var(--accent))] text-[rgb(var(--accent-fg))]'
                : 'border border-[rgb(var(--border))] bg-[rgb(var(--surface))] text-[rgb(var(--fg-muted))] hover:text-[rgb(var(--fg))]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[rgb(var(--fg-muted))]" />
          <Input
            placeholder="Search bill number, customer, or notes…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <NativeSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-40">
          <option value="all">All statuses</option>
          <option value="draft">Draft</option>
          <option value="unpaid">Unpaid</option>
          <option value="partly_paid">Partly Paid</option>
          <option value="paid">Paid</option>
          <option value="overdue">Overdue</option>
          <option value="issued">Issued</option>
          <option value="accepted">Accepted</option>
          <option value="converted">Converted</option>
          <option value="cancelled">Cancelled</option>
        </NativeSelect>
      </div>

      {/* Offline Drafts */}
      {offlineDrafts.length > 0 ? (
        <Card className="border-[rgb(var(--warning))]/40">
          <CardContent className="space-y-2 pt-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-[rgb(var(--warning))]">
              <WifiOff className="h-4 w-4" />
              Saved on this device ({offlineDrafts.length} offline draft{offlineDrafts.length === 1 ? '' : 's'})
            </p>
            {offlineDrafts.map((od) => (
              <div key={od.localId} className="flex items-center justify-between gap-2 rounded-lg bg-[rgb(var(--surface-muted))] px-3 py-2 text-xs">
                <span>
                  {String(od.payload.doc_type ?? 'invoice')} · saved {formatDateIN(od.updatedAt)}
                </span>
                <div className="flex gap-2">
                  <Link to={`/bills/new?localDraft=${encodeURIComponent(od.localId)}`} className="font-medium text-[rgb(var(--accent))]">
                    Open
                  </Link>
                  <button
                    type="button"
                    className="text-[rgb(var(--danger))]"
                    onClick={async () => {
                      await deleteOfflineDraft(od.localId)
                      setOfflineDrafts(await listOfflineDrafts())
                    }}
                  >
                    Discard
                  </button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {docsQ.isLoading ? (
        <LoadingCard lines={5} />
      ) : docsQ.isError ? (
        <ErrorState message={docsQ.error.message} onRetry={() => void docsQ.refetch()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No documents found"
          description="Create your first GST invoice, quotation, or delivery challan."
          action={
            <Button asChild>
              <Link to="/bills/new?type=invoice">
                <Plus className="h-4 w-4" />
                Create invoice
              </Link>
            </Button>
          }
        />
      ) : (
        <div className="grid gap-2.5">
          {filtered.map((d) => {
            const custName = String((d.customer_snapshot as Record<string, unknown>)?.name ?? 'Draft customer')
            return (
              <Link key={d.id} to={d.status === 'draft' ? `/bills/new?draft=${d.id}` : `/bills/${d.id}`}>
                <Card className="hover:border-[rgb(var(--accent))]/60 transition-colors">
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-4">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold">{d.doc_no || 'DRAFT'}</span>
                        <Badge variant="neutral">{DOC_TYPE_LABELS[d.doc_type]}</Badge>
                        <Badge variant={statusVariant(d.status)}>{d.status.replace('_', ' ')}</Badge>
                      </div>
                      <p className="truncate text-sm font-medium">{custName}</p>
                      <p className="text-xs text-[rgb(var(--fg-muted))]">{formatDateIN(d.doc_date)}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-base font-bold tabular-nums">{formatINR(d.grand_total)}</p>
                      {Number(d.balance_due) > 0 && d.status !== 'cancelled' ? (
                        <p className="text-xs tabular-nums text-[rgb(var(--danger))]">Due: {formatINR(d.balance_due)}</p>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
