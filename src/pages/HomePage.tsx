import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Circle,
  Database,
  Download,
  HardDrive,
  Plus,
  Settings,
  ShieldCheck,
  Smartphone,
  Wrench,
} from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertBanner, ErrorState, LoadingCard } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/overlays'
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/primitives'
import { useAuth } from '@/lib/auth'
import { useDashboardSummary } from '@/lib/data-hooks'
import { usePwaInstall } from '@/lib/network'
import { useBusinessSettings, useStorageUsage } from '@/lib/queries'
import { formatBytes, formatINR, getFyCode } from '@/lib/utils'

export function HomePage() {
  const { profile, isOwner } = useAuth()
  const { canInstall, showIosGuide, triggerInstall } = usePwaInstall()
  const [iosOpen, setIosOpen] = useState(false)
  const businessQuery = useBusinessSettings(Boolean(profile))
  const dashQ = useDashboardSummary(Boolean(profile))
  const usageQuery = useStorageUsage(isOwner)

  if (businessQuery.isLoading) {
    return (
      <div className="space-y-4">
        <LoadingCard lines={3} />
        <LoadingCard lines={4} />
      </div>
    )
  }

  if (businessQuery.isError) {
    return (
      <ErrorState
        title="Could not load business profile"
        message={businessQuery.error.message}
        onRetry={() => void businessQuery.refetch()}
      />
    )
  }

  const business = businessQuery.data
  const dash = dashQ.data
  const checks = [
    { label: 'Legal or trade business name', done: Boolean(business?.legal_name || business?.trade_name) },
    { label: 'Business state selected (for CGST/SGST/IGST)', done: Boolean(business?.state_code) },
    { label: 'GSTIN entered (or set Unregistered)', done: business?.gst_type === 'unregistered' || Boolean(business?.gstin) },
    { label: 'Bank details or UPI ID added', done: Boolean(business?.upi_id || business?.bank_account_no) },
    { label: 'Logo or signature uploaded', done: Boolean(business?.logo_storage_path || business?.signature_storage_path) },
  ]
  const doneCount = checks.filter((c) => c.done).length

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
            Welcome{profile?.full_name ? `, ${profile.full_name}` : ''}
          </h1>
          <p className="text-sm text-[rgb(var(--fg-muted))]">
            Financial Year {getFyCode()} · Live business overview
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canInstall ? (
            <Button variant="outline" onClick={() => void triggerInstall()}>
              <Download className="h-4 w-4" />
              Install app
            </Button>
          ) : showIosGuide ? (
            <Button variant="outline" onClick={() => setIosOpen(true)}>
              <Smartphone className="h-4 w-4" />
              Install app
            </Button>
          ) : null}
          <Button asChild>
            <Link to="/bills/new?type=invoice">
              <Plus className="h-4 w-4" />
              New Bill
            </Link>
          </Button>
        </div>
      </div>

      {business?.turnover_band === 'above_5cr' ? (
        <AlertBanner variant="warning" title="Government e-invoicing reminder">
          Turnover is set above ₹5 crore. Government e-invoicing (IRN &amp; signed QR) is compulsory for B2B invoices and exports; this app does not generate IRNs.
        </AlertBanner>
      ) : null}

      {/* Live KPI cards */}
      {dash ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <KpiCard label="Today's Sales" value={formatINR(dash.today_sales)} />
          <KpiCard label="This Month Sales" value={formatINR(dash.month_sales)} />
          <KpiCard label="Today's Collections" value={formatINR(dash.today_collections)} />
          <KpiCard label="Month Collections" value={formatINR(dash.month_collections)} />
          <KpiCard label="Outstanding Receivable" value={formatINR(dash.outstanding)} tone={Number(dash.outstanding) > 0 ? 'danger' : 'default'} />
          <KpiCard label="Month GST Collected" value={formatINR(dash.month_gst)} />
        </div>
      ) : dashQ.isLoading ? (
        <LoadingCard lines={2} />
      ) : null}

      {dash ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Link to="/products">
            <Card className="hover:border-[rgb(var(--accent))]/60 transition-colors">
              <CardContent className="flex items-center justify-between pt-4">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <AlertTriangle className="h-4 w-4 text-[rgb(var(--warning))]" />
                  Low Stock Items
                </span>
                <Badge variant={dash.low_stock_count > 0 ? 'warning' : 'success'}>{dash.low_stock_count}</Badge>
              </CardContent>
            </Card>
          </Link>
          <Link to="/jobs">
            <Card className="hover:border-[rgb(var(--accent))]/60 transition-colors">
              <CardContent className="flex items-center justify-between pt-4">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Wrench className="h-4 w-4 text-[rgb(var(--accent))]" />
                  Pending Jobs
                </span>
                <Badge variant="accent">{dash.pending_jobs_count}</Badge>
              </CardContent>
            </Card>
          </Link>
          <Link to="/jobs">
            <Card className="hover:border-[rgb(var(--accent))]/60 transition-colors">
              <CardContent className="flex items-center justify-between pt-4">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <CalendarClock className="h-4 w-4 text-[rgb(var(--danger))]" />
                  AMCs Due (30d)
                </span>
                <Badge variant={dash.amcs_due_count > 0 ? 'danger' : 'success'}>{dash.amcs_due_count}</Badge>
              </CardContent>
            </Card>
          </Link>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {doneCount < checks.length ? (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Business setup checklist</CardTitle>
                <Badge variant="accent">{doneCount}/{checks.length}</Badge>
              </div>
              <CardDescription>Complete before issuing real tax invoices.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {checks.map((item) => (
                <div key={item.label} className="flex items-center gap-2.5 text-sm">
                  {item.done ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[rgb(var(--success))]" />
                  ) : (
                    <Circle className="h-4 w-4 shrink-0 text-[rgb(var(--fg-muted))]" />
                  )}
                  <span className={item.done ? 'text-[rgb(var(--fg-muted))]' : 'font-medium'}>{item.label}</span>
                </div>
              ))}
              {isOwner ? (
                <Button asChild variant="outline" size="sm" className="mt-2">
                  <Link to="/settings"><Settings className="h-4 w-4" />Open Settings</Link>
                </Button>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {isOwner ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[rgb(var(--accent))]" />
                Free-plan capacity
              </CardTitle>
              <CardDescription>Supabase Free database &amp; storage usage.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {usageQuery.data ? (
                <>
                  <UsageMeter icon={<Database className="h-4 w-4" />} label="Postgres database" used={usageQuery.data.db_bytes} limit={usageQuery.data.db_limit_bytes} />
                  <UsageMeter icon={<HardDrive className="h-4 w-4" />} label={`File storage (${usageQuery.data.storage_object_count} files)`} used={usageQuery.data.storage_bytes} limit={usageQuery.data.storage_limit_bytes} />
                </>
              ) : usageQuery.isLoading ? (
                <p className="text-sm text-[rgb(var(--fg-muted))]">Checking usage…</p>
              ) : usageQuery.isError ? (
                <AlertBanner variant="danger">{usageQuery.error.message}</AlertBanner>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
      </div>

      <Dialog open={iosOpen} onOpenChange={setIosOpen}>
        <DialogContent title="Install on iPhone / iPad" description="Takes 5 seconds — no App Store required.">
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed">
            <li>Open this website in <strong>Safari</strong>.</li>
            <li>Tap the <strong>Share</strong> icon (square with arrow pointing up).</li>
            <li>Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
          </ol>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function KpiCard({ label, value, tone = 'default' }: { label: string; value: string; tone?: 'default' | 'danger' }) {
  return (
    <Card>
      <CardContent className="pt-4">
        <p className="text-xs text-[rgb(var(--fg-muted))]">{label}</p>
        <p className={`mt-1 text-lg font-bold tabular-nums sm:text-xl ${tone === 'danger' ? 'text-[rgb(var(--danger))]' : ''}`}>
          {value}
        </p>
      </CardContent>
    </Card>
  )
}

function UsageMeter({ icon, label, used, limit }: { icon: React.ReactNode; label: string; used: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-2 font-medium">{icon}{label}</span>
        <span className="tabular-nums text-xs text-[rgb(var(--fg-muted))]">{formatBytes(used)} / {formatBytes(limit)} ({pct}%)</span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
        <div
          className={pct >= 80 ? 'h-full bg-[rgb(var(--danger))]' : pct >= 60 ? 'h-full bg-[rgb(var(--warning))]' : 'h-full bg-[rgb(var(--accent))]'}
          style={{ width: `${Math.max(pct, used > 0 ? 2 : 0)}%` }}
        />
      </div>
    </div>
  )
}
