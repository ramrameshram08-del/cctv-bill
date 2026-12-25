import { Building2, Download, MapPin, Plus, Search, Trash2, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { AlertBanner, EmptyState, ErrorState, LoadingCard } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, Label, NativeSelect, Textarea } from '@/components/ui/form-controls'
import { Dialog, DialogContent } from '@/components/ui/overlays'
import { Badge, Card, CardContent } from '@/components/ui/primitives'
import { dk, useCustomers, useCustomerSites, useDocuments, usePayments } from '@/lib/data-hooks'
import type { Customer, CustomerSite } from '@/lib/domain-types'
import { exportCsv, exportExcel } from '@/lib/export'
import { validateGstin } from '@/lib/gstin'
import { useIndianStates } from '@/lib/queries'
import { requireSupabase } from '@/lib/supabase'
import { formatDateIN, formatINR } from '@/lib/utils'
import Decimal from 'decimal.js'

export function CustomersPage() {
  const qc = useQueryClient()
  const customersQ = useCustomers()
  const sitesQ = useCustomerSites()
  const docsQ = useDocuments()
  const paymentsQ = usePayments()
  const statesQ = useIndianStates()

  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Partial<Customer> | null>(null)
  const [detailCustomer, setDetailCustomer] = useState<Customer | null>(null)

  const customers = customersQ.data ?? []
  const sites = sitesQ.data ?? []
  const docs = docsQ.data ?? []
  const payments = paymentsQ.data ?? []
  const states = statesQ.data ?? []
  const stateMap = new Map(states.map((s) => [s.code, s.name]))

  const filtered = customers.filter((c) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return (
      c.name.toLowerCase().includes(q) ||
      c.mobile.toLowerCase().includes(q) ||
      c.gstin.toLowerCase().includes(q) ||
      c.city.toLowerCase().includes(q)
    )
  })

  const getOutstanding = (customer: Customer): string => {
    let bal = new Decimal(customer.opening_balance || 0)
    for (const d of docs) {
      if (d.customer_id !== customer.id || d.status === 'draft' || d.status === 'cancelled') continue
      if (d.doc_type === 'invoice' || d.doc_type === 'bill_of_supply' || d.doc_type === 'debit_note') {
        bal = bal.add(d.payable_total || 0)
      } else if (d.doc_type === 'credit_note') {
        bal = bal.sub(d.payable_total || 0)
      }
    }
    for (const p of payments) {
      if (p.customer_id === customer.id && !p.is_voided) bal = bal.sub(p.amount || 0)
    }
    return bal.toFixed(2)
  }

  const handleExport = (kind: 'csv' | 'xlsx') => {
    const headers = ['Type', 'Name', 'Contact', 'Mobile', 'Email', 'GSTIN', 'State Code', 'City', 'Address', 'PIN', 'Outstanding']
    const rows = filtered.map((c) => [
      c.customer_type.toUpperCase(),
      c.name,
      c.contact_person,
      c.mobile,
      c.email,
      c.gstin,
      c.state_code ?? '',
      c.city,
      c.billing_address,
      c.pincode,
      getOutstanding(c),
    ])
    if (kind === 'csv') exportCsv('customers.csv', headers, rows)
    else void exportExcel('customers.xlsx', [{ name: 'Customers', headers, rows }])
  }

  if (customersQ.isLoading) return <LoadingCard lines={5} />
  if (customersQ.isError) return <ErrorState message={customersQ.error.message} onRetry={() => void customersQ.refetch()} />

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Customers</h1>
          <p className="text-sm text-[rgb(var(--fg-muted))]">
            B2B and B2C buyers, multiple installation sites, GSTIN check-digit validation, and ledger.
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
          <Button
            onClick={() =>
              setEditing({
                customer_type: 'b2c',
                name: '',
                contact_person: '',
                mobile: '',
                email: '',
                gstin: '',
                billing_address: '',
                city: '',
                pincode: '',
                state_code: '',
                opening_balance: '0.00',
                notes: '',
              })
            }
          >
            <UserPlus className="h-4 w-4" />
            Add customer
          </Button>
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[rgb(var(--fg-muted))]" />
        <Input
          placeholder="Search name, mobile, GSTIN, or city…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-6 w-6" />}
          title="No customers found"
          description={search ? 'Try another search term.' : 'Add your first B2B or B2C customer to start billing.'}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filtered.map((c) => {
            const siteCount = sites.filter((s) => s.customer_id === c.id).length
            const outstanding = getOutstanding(c)
            const hasDue = new Decimal(outstanding).gt(0)
            return (
              <Card key={c.id} className="cursor-pointer hover:border-[rgb(var(--accent))]/60 transition-colors" onClick={() => setDetailCustomer(c)}>
                <CardContent className="space-y-2 pt-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-semibold">{c.name}</p>
                        <Badge variant={c.customer_type === 'b2b' ? 'accent' : 'neutral'}>
                          {c.customer_type.toUpperCase()}
                        </Badge>
                      </div>
                      <p className="text-xs text-[rgb(var(--fg-muted))]">
                        {c.mobile || 'No mobile'} {c.state_code ? `· ${c.state_code} ${stateMap.get(c.state_code) ?? ''}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`text-sm font-semibold tabular-nums ${hasDue ? 'text-[rgb(var(--danger))]' : 'text-[rgb(var(--success))]'}`}>
                        {formatINR(outstanding)}
                      </p>
                      <p className="text-[11px] text-[rgb(var(--fg-muted))]">Balance</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[rgb(var(--fg-muted))]">
                    <span className="font-mono">{c.gstin || 'Unregistered'}</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" />
                      {siteCount} site{siteCount === 1 ? '' : 's'}
                    </span>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Add / Edit Customer Dialog */}
      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent title={editing?.id ? 'Edit Customer' : 'Add Customer'} description="GSTIN auto-fills the state code and checks the official check digit.">
          {editing ? (
            <CustomerForm
              initial={editing}
              states={states}
              onCancel={() => setEditing(null)}
              onSaved={() => {
                void qc.invalidateQueries({ queryKey: dk.customers })
                setEditing(null)
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Customer Detail: Sites & Ledger */}
      <Dialog open={Boolean(detailCustomer)} onOpenChange={(o) => !o && setDetailCustomer(null)}>
        <DialogContent
          className="max-w-2xl"
          title={detailCustomer?.name ?? 'Customer'}
          description={detailCustomer ? `${detailCustomer.customer_type.toUpperCase()} · ${detailCustomer.gstin || 'Unregistered'}` : undefined}
        >
          {detailCustomer ? (
            <CustomerDetailModal
              customer={detailCustomer}
              sites={sites.filter((s) => s.customer_id === detailCustomer.id)}
              docs={docs.filter((d) => d.customer_id === detailCustomer.id)}
              payments={payments.filter((p) => p.customer_id === detailCustomer.id)}
              states={states}
              onEdit={() => {
                setEditing(detailCustomer)
                setDetailCustomer(null)
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export function CustomerForm({
  initial,
  states,
  onCancel,
  onSaved,
}: {
  initial: Partial<Customer>
  states: { code: string; name: string }[]
  onCancel: () => void
  onSaved: (customer: Customer) => void
}) {
  const [customerType, setCustomerType] = useState<'b2b' | 'b2c'>(initial.customer_type ?? 'b2c')
  const [name, setName] = useState(initial.name ?? '')
  const [contactPerson, setContactPerson] = useState(initial.contact_person ?? '')
  const [mobile, setMobile] = useState(initial.mobile ?? '')
  const [email, setEmail] = useState(initial.email ?? '')
  const [gstin, setGstin] = useState(initial.gstin ?? '')
  const [stateCode, setStateCode] = useState(initial.state_code ?? '')
  const [address, setAddress] = useState(initial.billing_address ?? '')
  const [city, setCity] = useState(initial.city ?? '')
  const [pincode, setPincode] = useState(initial.pincode ?? '')
  const [openingBalance, setOpeningBalance] = useState(String(initial.opening_balance ?? '0.00'))
  const [notes, setNotes] = useState(initial.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const handleGstinChange = (raw: string) => {
    const clean = raw.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15)
    setGstin(clean)
    if (clean.length === 15) {
      const check = validateGstin(clean)
      if (check.valid && check.stateCode) {
        setStateCode(check.stateCode)
        setCustomerType('b2b')
      }
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setErr('Customer name is required.')
    const check = validateGstin(gstin)
    if (!check.valid) return setErr(check.error)
    if (pincode && !/^[0-9]{6}$/.test(pincode)) return setErr('PIN code must be 6 digits.')

    setErr(null)
    setSaving(true)
    try {
      const payload = {
        customer_type: customerType,
        name: name.trim(),
        contact_person: contactPerson.trim(),
        mobile: mobile.trim(),
        email: email.trim(),
        gstin: gstin.trim().toUpperCase(),
        state_code: stateCode || null,
        billing_address: address.trim(),
        city: city.trim(),
        pincode: pincode.trim(),
        opening_balance: openingBalance || '0.00',
        notes: notes.trim(),
      }
      const sb = requireSupabase()
      const res = initial.id
        ? await sb.from('customers').update(payload).eq('id', initial.id).select('*').single()
        : await sb.from('customers').insert(payload).select('*').single()
      if (res.error) throw res.error
      toast.success(initial.id ? 'Customer updated.' : 'Customer added.')
      onSaved(res.data as Customer)
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Could not save customer.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
      {err ? <AlertBanner variant="danger">{err}</AlertBanner> : null}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>Type</Label>
          <NativeSelect value={customerType} onChange={(e) => setCustomerType(e.target.value === 'b2b' ? 'b2b' : 'b2c')}>
            <option value="b2c">B2C (Consumer)</option>
            <option value="b2b">B2B (Business)</option>
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label>Mobile</Label>
          <Input value={mobile} onChange={(e) => setMobile(e.target.value)} inputMode="tel" />
        </div>
      </div>
      <div className="space-y-1">
        <Label>Customer / Business Name *</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} required />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label>GSTIN (optional)</Label>
          <Input value={gstin} onChange={(e) => handleGstinChange(e.target.value)} maxLength={15} className="font-mono uppercase" placeholder="Auto-fills state" />
        </div>
        <div className="space-y-1">
          <Label>State</Label>
          <NativeSelect value={stateCode} onChange={(e) => setStateCode(e.target.value)}>
            <option value="">Select state…</option>
            {states.map((s) => (
              <option key={s.code} value={s.code}>
                {s.code} — {s.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="space-y-1">
        <Label>Billing Address</Label>
        <Textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={2} placeholder="Mandatory for unregistered bills ≥ ₹50,000" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>City</Label>
          <Input value={city} onChange={(e) => setCity(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label>PIN code</Label>
          <Input value={pincode} onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>Contact person</Label>
          <Input value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label>Opening balance (₹)</Label>
          <Input value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} inputMode="decimal" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label>Email</Label>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label>Notes</Label>
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save customer'}</Button>
      </div>
    </form>
  )
}

function CustomerDetailModal({
  customer,
  sites,
  docs,
  payments,
  states,
  onEdit,
}: {
  customer: Customer
  sites: CustomerSite[]
  docs: { id: string; doc_type: string; doc_no: string | null; doc_date: string; status: string; payable_total: string }[]
  payments: { id: string; payment_date: string; mode: string; amount: string; reference_no: string; is_voided: boolean }[]
  states: { code: string; name: string }[]
  onEdit: () => void
}) {
  const qc = useQueryClient()
  const [siteName, setSiteName] = useState('')
  const [siteAddr, setSiteAddr] = useState('')
  const [siteState, setSiteState] = useState(customer.state_code ?? '')
  const [addingSite, setAddingSite] = useState(false)

  const addSite = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!siteName.trim()) return
    setAddingSite(true)
    try {
      const { error } = await requireSupabase().from('customer_sites').insert({
        customer_id: customer.id,
        site_name: siteName.trim(),
        address: siteAddr.trim(),
        state_code: siteState || null,
        is_default: sites.length === 0,
      })
      if (error) throw error
      setSiteName('')
      setSiteAddr('')
      void qc.invalidateQueries({ queryKey: ['customer_sites'] })
      toast.success('Installation site added.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add site.')
    } finally {
      setAddingSite(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[rgb(var(--surface-muted))] p-3 text-sm">
        <div>
          <p>{customer.billing_address || 'No billing address saved'}</p>
          <p className="text-xs text-[rgb(var(--fg-muted))]">{customer.mobile} {customer.email ? `· ${customer.email}` : ''}</p>
        </div>
        <Button variant="outline" size="sm" onClick={onEdit}>Edit details</Button>
      </div>

      {/* Installation sites */}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Installation sites ({sites.length})</h3>
        {sites.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-2 rounded-lg border border-[rgb(var(--border))] p-2.5 text-sm">
            <div className="min-w-0">
              <p className="font-medium">{s.site_name} {s.is_default ? <Badge variant="accent">Default</Badge> : null}</p>
              <p className="truncate text-xs text-[rgb(var(--fg-muted))]">{s.address || '—'} {s.state_code ? `(State ${s.state_code})` : ''}</p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Delete site ${s.site_name}`}
              className="text-[rgb(var(--danger))]"
              onClick={async () => {
                if (!window.confirm(`Remove site "${s.site_name}"?`)) return
                const { error } = await requireSupabase().from('customer_sites').delete().eq('id', s.id)
                if (error) toast.error(error.message)
                else void qc.invalidateQueries({ queryKey: ['customer_sites'] })
              }}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <form onSubmit={(e) => void addSite(e)} className="grid gap-2 pt-1 sm:grid-cols-4">
          <Input placeholder="Site name" value={siteName} onChange={(e) => setSiteName(e.target.value)} />
          <Input placeholder="Site address" value={siteAddr} onChange={(e) => setSiteAddr(e.target.value)} />
          <NativeSelect value={siteState} onChange={(e) => setSiteState(e.target.value)}>
            <option value="">State…</option>
            {states.map((st) => (
              <option key={st.code} value={st.code}>{st.code} — {st.name}</option>
            ))}
          </NativeSelect>
          <Button type="submit" disabled={addingSite}>
            <Plus className="h-4 w-4" />
            Add site
          </Button>
        </form>
      </div>

      {/* Ledger */}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Ledger (Invoices &amp; Payments)</h3>
        {docs.length === 0 && payments.length === 0 ? (
          <p className="text-xs text-[rgb(var(--fg-muted))]">No transactions yet.</p>
        ) : (
          <div className="max-h-56 space-y-1.5 overflow-y-auto">
            {docs
              .filter((d) => d.status !== 'draft')
              .map((d) => (
                <div key={d.id} className="flex items-center justify-between rounded border border-[rgb(var(--border))] px-3 py-2 text-xs">
                  <span>
                    <strong className="font-mono">{d.doc_no}</strong> · {formatDateIN(d.doc_date)} · {d.status}
                  </span>
                  <span className="tabular-nums font-medium">{formatINR(d.payable_total)}</span>
                </div>
              ))}
            {payments
              .filter((p) => !p.is_voided)
              .map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded bg-[rgb(var(--success-soft))] px-3 py-2 text-xs text-[rgb(var(--success))]">
                  <span>
                    Payment ({p.mode}) · {formatDateIN(p.payment_date)} {p.reference_no ? `· ${p.reference_no}` : ''}
                  </span>
                  <span className="tabular-nums font-medium">−{formatINR(p.amount)}</span>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  )
}
