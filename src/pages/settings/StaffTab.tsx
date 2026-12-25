import { KeyRound, UserPlus, Users } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { AlertBanner, EmptyState, ErrorState, LoadingCard } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, Label } from '@/components/ui/form-controls'
import { Dialog, DialogContent } from '@/components/ui/overlays'
import { Badge, Card, CardContent } from '@/components/ui/primitives'
import { useManageStaff, useStaffList } from '@/lib/queries'
import type { UserProfile } from '@/lib/types'

export function StaffTab() {
  const query = useStaffList()
  const manage = useManageStaff()
  const [createOpen, setCreateOpen] = useState(false)
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null)

  if (query.isLoading) return <LoadingCard lines={4} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />

  const users = query.data ?? []

  return (
    <div className="space-y-4">
      <AlertBanner variant="info" title="No email/SMS OTP needed">
        Staff accounts are created and password-reset directly via the <code className="font-mono">manage-staff</code> Supabase Edge Function. Staff cannot see purchase prices, profit, audit logs, or GST settings.
      </AlertBanner>

      <div className="flex justify-end">
        <Button onClick={() => setCreateOpen(true)}>
          <UserPlus className="h-4 w-4" />
          Add staff account
        </Button>
      </div>

      {users.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="No user profiles found"
          description="Add your staff members so they can create quotations and bills."
        />
      ) : (
        <div className="grid gap-3">
          {users.map((u) => (
            <Card key={u.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-4">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold">{u.full_name || 'Unnamed'}</p>
                    <Badge variant={u.role === 'owner' ? 'accent' : 'neutral'}>
                      {u.role === 'owner' ? 'Owner' : 'Staff'}
                    </Badge>
                    <Badge variant={u.is_active ? 'success' : 'danger'}>
                      {u.is_active ? 'Active' : 'Disabled'}
                    </Badge>
                  </div>
                  <p className="truncate text-sm text-[rgb(var(--fg-muted))]">{u.email}</p>
                  {u.phone ? <p className="text-xs text-[rgb(var(--fg-muted))]">{u.phone}</p> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => setResetTarget(u)}>
                    <KeyRound className="h-3.5 w-3.5" />
                    Reset password
                  </Button>
                  {u.role !== 'owner' ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={manage.isPending}
                      onClick={async () => {
                        const verb = u.is_active ? 'disable' : 'enable'
                        if (!window.confirm(`${u.is_active ? 'Disable' : 'Enable'} access for ${u.full_name || u.email}?`)) return
                        try {
                          await manage.mutateAsync({
                            action: 'set_active',
                            user_id: u.id,
                            is_active: !u.is_active,
                          })
                          toast.success(`Account ${verb}d.`)
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : `Could not ${verb} account.`)
                        }
                      }}
                    >
                      {u.is_active ? 'Disable' : 'Enable'}
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent title="Add staff account" description="Share the email and password privately with your staff member.">
          <CreateStaffForm
            saving={manage.isPending}
            onCancel={() => setCreateOpen(false)}
            onSubmit={async (values) => {
              try {
                await manage.mutateAsync({ action: 'create', ...values })
                toast.success('Staff account created.')
                setCreateOpen(false)
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Could not create staff account.')
              }
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(resetTarget)} onOpenChange={(o) => !o && setResetTarget(null)}>
        <DialogContent
          title="Reset password"
          description={resetTarget ? `Set a new password (min 10 chars) for ${resetTarget.email}` : undefined}
        >
          {resetTarget ? (
            <ResetPasswordForm
              saving={manage.isPending}
              onCancel={() => setResetTarget(null)}
              onSubmit={async (password) => {
                try {
                  await manage.mutateAsync({ action: 'reset_password', user_id: resetTarget.id, password })
                  toast.success('Password updated.')
                  setResetTarget(null)
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Password reset failed.')
                }
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function CreateStaffForm({
  saving,
  onCancel,
  onSubmit,
}: {
  saving: boolean
  onCancel: () => void
  onSubmit: (v: { full_name: string; email: string; phone: string; password: string }) => Promise<void>
}) {
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState<string | null>(null)

  return (
    <form
      className="space-y-3.5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!fullName.trim()) return setErr('Full name is required.')
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setErr('Enter a valid email.')
        if (password.length < 10) return setErr('Password must be at least 10 characters.')
        setErr(null)
        void onSubmit({ full_name: fullName.trim(), email: email.trim(), phone: phone.trim(), password })
      }}
    >
      {err ? <AlertBanner variant="danger">{err}</AlertBanner> : null}
      <div className="space-y-1">
        <Label>Full name *</Label>
        <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label>Email *</Label>
        <Input type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label>Phone</Label>
        <Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label>Password (min 10 characters) *</Label>
        <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Creating…' : 'Create staff'}</Button>
      </div>
    </form>
  )
}

function ResetPasswordForm({
  saving,
  onCancel,
  onSubmit,
}: {
  saving: boolean
  onCancel: () => void
  onSubmit: (password: string) => Promise<void>
}) {
  const [password, setPassword] = useState('')
  const [err, setErr] = useState<string | null>(null)
  return (
    <form
      className="space-y-3.5"
      onSubmit={(e) => {
        e.preventDefault()
        if (password.length < 10) return setErr('Password must be at least 10 characters.')
        setErr(null)
        void onSubmit(password)
      }}
    >
      {err ? <AlertBanner variant="danger">{err}</AlertBanner> : null}
      <div className="space-y-1">
        <Label>New password *</Label>
        <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Updating…' : 'Update password'}</Button>
      </div>
    </form>
  )
}
