import { ClipboardList } from 'lucide-react'
import { useState } from 'react'
import { EmptyState, ErrorState, LoadingCard } from '@/components/common/StateFeedback'
import { NativeSelect } from '@/components/ui/form-controls'
import { Badge, Card, CardContent } from '@/components/ui/primitives'
import { useAuditLogs } from '@/lib/queries'
import { formatDateIN } from '@/lib/utils'

const FILTERS = [
  'all',
  'business_settings',
  'document_sequences',
  'hsn_sac_codes',
  'user_profiles',
  'documents',
  'payments',
  'customers',
  'products',
  'product_costs',
  'expenses',
]

export function AuditLogTab() {
  const [filter, setFilter] = useState('all')
  const query = useAuditLogs(filter)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[rgb(var(--fg-muted))]">
          Append-only record of creations, edits, cancellations, payments, and settings changes.
        </p>
        <NativeSelect value={filter} onChange={(e) => setFilter(e.target.value)} className="w-52">
          {FILTERS.map((f) => (
            <option key={f} value={f}>
              {f === 'all' ? 'All tables' : f}
            </option>
          ))}
        </NativeSelect>
      </div>

      {query.isLoading ? (
        <LoadingCard lines={5} />
      ) : query.isError ? (
        <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />
      ) : !query.data || query.data.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-6 w-6" />}
          title="No audit events yet"
          description="Every settings edit, staff change, payment, and invoice action will appear here automatically."
        />
      ) : (
        <div className="space-y-2.5">
          {query.data.map((row) => (
            <Card key={row.id}>
              <CardContent className="space-y-1.5 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="accent">{row.action}</Badge>
                    <span className="font-mono text-xs font-medium">{row.entity_table}</span>
                  </div>
                  <span className="text-xs tabular-nums text-[rgb(var(--fg-muted))]">
                    {formatDateIN(row.created_at)}{' '}
                    {new Date(row.created_at).toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                {row.reason ? <p className="text-xs text-[rgb(var(--fg))]">{row.reason}</p> : null}
                <p className="font-mono text-[11px] text-[rgb(var(--fg-muted))] break-all">
                  Record: {row.entity_id || '—'}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
