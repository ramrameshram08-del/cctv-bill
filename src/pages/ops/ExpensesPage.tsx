import { useQueryClient } from '@tanstack/react-query'
import Decimal from 'decimal.js'
import { Plus, ShieldAlert, Wallet } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { AlertBanner, EmptyState, ErrorState, LoadingCard } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, Label, NativeSelect } from '@/components/ui/form-controls'
import { Dialog, DialogContent } from '@/components/ui/overlays'
import { Badge, Card, CardContent } from '@/components/ui/primitives'
import { useAuth } from '@/lib/auth'
import { dk, useExpenses } from '@/lib/data-hooks'
import { requireSupabase } from '@/lib/supabase'
import { formatDateIN, formatINR } from '@/lib/utils'

export function ExpensesPage() {
  const { isOwner } = useAuth()
  const qc = useQueryClient()
  const expQ = useExpenses(isOwner)
  const [open, setOpen] = useState(false)

  if (!isOwner) {
    return (
      <AlertBanner variant="danger" title="Owner access required">
        <span className="inline-flex items-center gap-1.5"><ShieldAlert className="h-4 w-4" />Expenses are Owner-only by default.</span>
      </AlertBanner>
    )
  }

  const rows = expQ.data ?? []
  const total = rows.reduce((acc, r) => acc.add(r.amount || 0), new Decimal(0))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Expenses</h1>
          <p className="text-sm text-[rgb(var(--fg-muted))]">Total recorded: <strong className="tabular-nums">{formatINR(total)}</strong></p>
        </div>
        <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" />Add expense</Button>
      </div>

      {expQ.isLoading ? (
        <LoadingCard lines={4} />
      ) : expQ.isError ? (
        <ErrorState message={expQ.error.message} onRetry={() => void expQ.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<Wallet className="h-6 w-6" />} title="No expenses recorded" description="Track fuel, salaries, rent, tools, and utilities for profit reports." />
      ) : (
        <div className="grid gap-2.5">
          {rows.map((e) => (
            <Card key={e.id}>
              <CardContent className="flex items-center justify-between gap-3 pt-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge variant="neutral">{e.category}</Badge>
                    <span className="font-medium text-sm">{e.description}</span>
                  </div>
                  <p className="text-xs text-[rgb(var(--fg-muted))]">{formatDateIN(e.expense_date)} · {e.payment_mode}</p>
                </div>
                <span className="font-bold tabular-nums">{formatINR(e.amount)}</span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Add Expense">
          <ExpenseForm onDone={() => { void qc.invalidateQueries({ queryKey: dk.expenses }); void qc.invalidateQueries({ queryKey: ['profit_summary'] }); setOpen(false) }} />
        </DialogContent>
      </Dialog>
    </div>
  )
}

function ExpenseForm({ onDone }: { onDone: () => void }) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [category, setCategory] = useState('fuel')
  const [desc, setDesc] = useState('')
  const [amount, setAmount] = useState('')
  const [mode, setMode] = useState('cash')
  const [busy, setBusy] = useState(false)
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault()
      let amt: Decimal
      try {
        amt = new Decimal(amount || '0')
      } catch {
        return toast.error('Enter a valid amount.')
      }
      if (amt.lte(0)) return toast.error('Amount must be greater than zero.')
      setBusy(true)
      const { error } = await requireSupabase().from('expenses').insert({ expense_date: date, category, description: desc.trim(), amount: amt.toFixed(2), payment_mode: mode })
      setBusy(false)
      if (error) return toast.error(error.message)
      toast.success('Expense added.')
      onDone()
    }}>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="space-y-1"><Label>Category</Label><NativeSelect value={category} onChange={(e) => setCategory(e.target.value)}>{['fuel', 'salary', 'rent', 'utilities', 'tools', 'transport', 'marketing', 'repairs', 'office', 'other'].map((c) => <option key={c} value={c}>{c}</option>)}</NativeSelect></div>
      </div>
      <div className="space-y-1"><Label>Description *</Label><Input value={desc} onChange={(e) => setDesc(e.target.value)} required /></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1"><Label>Amount (₹) *</Label><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></div>
        <div className="space-y-1"><Label>Mode</Label><NativeSelect value={mode} onChange={(e) => setMode(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank_transfer">Bank</option><option value="card">Card</option><option value="cheque">Cheque</option></NativeSelect></div>
      </div>
      <Button type="submit" className="w-full" disabled={busy}>Save expense</Button>
    </form>
  )
}
