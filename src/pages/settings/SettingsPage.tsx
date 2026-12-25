import { Download, ShieldAlert } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { AlertBanner, ErrorState, LoadingCard } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlays'
import { useAuth } from '@/lib/auth'
import { useBusinessSettings, useIndianStates } from '@/lib/queries'
import { requireSupabase } from '@/lib/supabase'
import { AuditLogTab } from './AuditLogTab'
import { BusinessSettingsTab } from './BusinessSettingsTab'
import { HsnSacTab } from './HsnSacTab'
import { NumberSeriesTab } from './NumberSeriesTab'
import { ResetDataTab } from './ResetDataTab'
import { StaffTab } from './StaffTab'

export function SettingsPage() {
  const { isOwner } = useAuth()
  const businessQuery = useBusinessSettings(isOwner)
  const statesQuery = useIndianStates(isOwner)
  const [exporting, setExporting] = useState(false)

  if (!isOwner) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-bold tracking-tight">Settings</h1>
        <AlertBanner variant="danger" title="Owner access required">
          <span className="inline-flex items-center gap-1.5">
            <ShieldAlert className="h-4 w-4" />
            Staff accounts cannot edit business settings, GST rules, number series, staff access, or view audit logs.
          </span>
        </AlertBanner>
      </div>
    )
  }

  const handleExportAll = async () => {
    setExporting(true)
    try {
      const sb = requireSupabase()
      const { data: sess } = await sb.auth.getSession()
      const token = sess.session?.access_token
      if (!token) throw new Error('Sign in again to export data.')
      const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/export-all-data`
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) throw new Error(`Export failed (${res.status})`)
      const blob = await res.blob()
      const a = document.createElement('a')
      const objUrl = URL.createObjectURL(blob)
      a.href = objUrl
      a.download = `cctv-billing-backup-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(objUrl), 1000)
      toast.success('Full data backup downloaded.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Settings</h1>
          <p className="text-sm text-[rgb(var(--fg-muted))]">
            Business profile, GST rules, document numbering, staff accounts, backup export, and audit history.
          </p>
        </div>
        <Button variant="outline" disabled={exporting} onClick={() => void handleExportAll()}>
          <Download className="h-4 w-4" />
          {exporting ? 'Exporting…' : 'Download all data'}
        </Button>
      </div>

      <Tabs defaultValue="business" className="space-y-4">
        <TabsList>
          <TabsTrigger value="business">Business</TabsTrigger>
          <TabsTrigger value="series">Number Series</TabsTrigger>
          <TabsTrigger value="hsn">HSN / SAC</TabsTrigger>
          <TabsTrigger value="staff">Staff</TabsTrigger>
          <TabsTrigger value="audit">Audit Log</TabsTrigger>
          <TabsTrigger value="reset">Reset Data</TabsTrigger>
        </TabsList>

        <TabsContent value="business">
          {businessQuery.isLoading || statesQuery.isLoading ? (
            <LoadingCard lines={6} />
          ) : businessQuery.isError ? (
            <ErrorState message={businessQuery.error.message} onRetry={() => void businessQuery.refetch()} />
          ) : statesQuery.isError ? (
            <ErrorState message={statesQuery.error.message} onRetry={() => void statesQuery.refetch()} />
          ) : businessQuery.data && statesQuery.data ? (
            <BusinessSettingsTab settings={businessQuery.data} states={statesQuery.data} />
          ) : null}
        </TabsContent>

        <TabsContent value="series"><NumberSeriesTab /></TabsContent>
        <TabsContent value="hsn"><HsnSacTab /></TabsContent>
        <TabsContent value="staff"><StaffTab /></TabsContent>
        <TabsContent value="audit"><AuditLogTab /></TabsContent>
        <TabsContent value="reset">
          <ResetDataTab onBackupClick={() => void handleExportAll()} backingUp={exporting} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
