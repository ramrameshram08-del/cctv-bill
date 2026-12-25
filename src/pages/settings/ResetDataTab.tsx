import { useQueryClient } from '@tanstack/react-query'
import { Download, Lock, RotateCcw, ShieldAlert } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { AlertBanner } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, Label, NativeSelect } from '@/components/ui/form-controls'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/primitives'
import { useAuth } from '@/lib/auth'
import { deleteOfflineDraft, listOfflineDrafts } from '@/lib/offline-cache'
import { extractFunctionError, requireSupabase } from '@/lib/supabase'

export function ResetDataTab({ onBackupClick, backingUp }: { onBackupClick: () => void; backingUp: boolean }) {
  const { profile } = useAuth()
  const qc = useQueryClient()
  const [mode, setMode] = useState<'transactions' | 'full'>('transactions')
  const [clearBusiness, setClearBusiness] = useState(false)
  const [phrase, setPhrase] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr(null)
    if (phrase.trim() !== 'RESET DATABASE') {
      setErr('Type RESET DATABASE exactly to confirm.')
      return
    }
    if (!password) {
      setErr('Enter your owner account password.')
      return
    }

    setBusy(true)
    try {
      const { data, error } = await requireSupabase().functions.invoke('reset-database', {
        body: {
          mode,
          clear_business: mode === 'full' && clearBusiness,
          confirmation_phrase: phrase.trim(),
          password,
        },
      })
      if (error || (data && typeof data === 'object' && 'error' in data && data.error)) {
        throw new Error(await extractFunctionError(error, data))
      }

      // Clear local offline drafts so old test drafts don't reappear
      const drafts = await listOfflineDrafts()
      for (const d of drafts) {
        await deleteOfflineDraft(d.localId)
      }

      setPhrase('')
      setPassword('')
      await qc.invalidateQueries()
      const payload = (data ?? {}) as { deleted_documents?: number; deleted_payments?: number }
      toast.success(
        `Database reset complete (${payload.deleted_documents ?? 0} docs, ${payload.deleted_payments ?? 0} payments cleared). Counters reset to 0001.`,
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Database reset failed.'
      setErr(message)
      toast.error(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <AlertBanner variant="danger" title="Danger Zone — permanent action">
        Deleted records cannot be undone. Always download a backup copy before resetting.
        Owner &amp; Staff logins, GST state codes, HSN/SAC list, and the Audit Log are <strong>never</strong> deleted.
      </AlertBanner>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-[rgb(var(--danger))]">
            <ShieldAlert className="h-5 w-5" />
            Step 1: Download a Backup First
          </CardTitle>
          <CardDescription>Save a full JSON copy of your current data before resetting.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" disabled={backingUp} onClick={onBackupClick}>
            <Download className="h-4 w-4" />
            {backingUp ? 'Exporting backup…' : 'Download all data backup'}
          </Button>
        </CardContent>
      </Card>

      <Card className="border-[rgb(var(--danger))]/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <RotateCcw className="h-4 w-4 text-[rgb(var(--danger))]" />
            Step 2: Reset Business Data
          </CardTitle>
          <CardDescription>
            Requires your exact owner password (<span className="font-mono">{profile?.email}</span>) and typing <strong className="font-mono">RESET DATABASE</strong>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleReset(e)} className="space-y-4">
            {err ? <AlertBanner variant="danger">{err}</AlertBanner> : null}

            <div className="space-y-1.5">
              <Label htmlFor="reset-mode">What should be cleared?</Label>
              <NativeSelect
                id="reset-mode"
                value={mode}
                onChange={(e) => {
                  const next = e.target.value === 'full' ? 'full' : 'transactions'
                  setMode(next)
                  if (next === 'transactions') setClearBusiness(false)
                }}
              >
                <option value="transactions">
                  Transactions only (recommended) — clears bills, payments, purchases, serials, jobs, AMC, expenses; keeps customers, items &amp; settings
                </option>
                <option value="full">
                  Full fresh start — clears everything above PLUS customers, products &amp; suppliers (keeps logins &amp; GST codes)
                </option>
              </NativeSelect>
            </div>

            {mode === 'full' ? (
              <label className="flex items-center gap-2.5 rounded-lg border border-[rgb(var(--border))] p-3 text-sm">
                <input
                  type="checkbox"
                  checked={clearBusiness}
                  onChange={(e) => setClearBusiness(e.target.checked)}
                />
                <span>Also clear business profile (name, GSTIN, bank, UPI, logo &amp; signature)</span>
              </label>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="reset-phrase">
                Type <strong className="font-mono">RESET DATABASE</strong> to confirm
              </Label>
              <Input
                id="reset-phrase"
                value={phrase}
                onChange={(e) => setPhrase(e.target.value)}
                placeholder="RESET DATABASE"
                className="font-mono"
                autoComplete="off"
                disabled={busy}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reset-password" className="flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" />
                Owner password *
              </Label>
              <Input
                id="reset-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your login password"
                autoComplete="current-password"
                disabled={busy}
              />
            </div>

            <Button
              type="submit"
              variant="destructive"
              size="lg"
              className="w-full sm:w-auto"
              disabled={busy || phrase.trim() !== 'RESET DATABASE' || !password}
            >
              <RotateCcw className="h-4 w-4" />
              {busy ? 'Verifying password & resetting…' : 'Reset Database Now'}
            </Button>
            <p className="text-xs text-[rgb(var(--fg-muted))]">
              Note: Uploaded logo, signature, and job photo files in Supabase Storage are not automatically removed; delete unused files from Storage if needed.
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
