import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { AlertBanner, ErrorState, LoadingCard } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, Label, NativeSelect, Textarea } from '@/components/ui/form-controls'
import { Dialog, DialogContent } from '@/components/ui/overlays'
import { Badge, Card, CardContent } from '@/components/ui/primitives'
import { useDeleteHsnSacCode, useHsnSacCodes, useSaveHsnSacCode } from '@/lib/queries'
import type { HsnSacCode } from '@/lib/types'

export function HsnSacTab() {
  const query = useHsnSacCodes()
  const saveMutation = useSaveHsnSacCode()
  const deleteMutation = useDeleteHsnSacCode()
  const [editing, setEditing] = useState<Partial<HsnSacCode> | null>(null)

  if (query.isLoading) return <LoadingCard lines={5} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />

  const codes = query.data ?? []

  return (
    <div className="space-y-4">
      <AlertBanner variant="warning" title="Confirm all starter codes with your CA">
        These editable HSN/SAC codes are starting suggestions only. Above ₹5 crore turnover, 6-digit HSN/SAC codes are mandatory on all invoices.
      </AlertBanner>

      <div className="flex justify-end">
        <Button
          onClick={() =>
            setEditing({
              code: '',
              kind: 'hsn',
              category: 'accessory',
              description: '',
              default_gst_rate: '18.00',
              needs_ca_confirmation: true,
              note: '',
            })
          }
        >
          <Plus className="h-4 w-4" />
          Add HSN / SAC
        </Button>
      </div>

      <div className="grid gap-3">
        {codes.map((row) => (
          <Card key={row.id}>
            <CardContent className="flex flex-wrap items-start justify-between gap-3 pt-4">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-base font-semibold">{row.code}</span>
                  <Badge variant="neutral">{row.kind.toUpperCase()}</Badge>
                  <Badge variant="accent">{Number(row.default_gst_rate)}% GST</Badge>
                  {row.needs_ca_confirmation ? <Badge variant="warning">Confirm with CA</Badge> : null}
                </div>
                <p className="text-sm font-medium">{row.description}</p>
                {row.note ? <p className="text-xs text-[rgb(var(--fg-muted))]">{row.note}</p> : null}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="icon" aria-label={`Edit ${row.code}`} onClick={() => setEditing(row)}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete ${row.code}`}
                  className="text-[rgb(var(--danger))]"
                  onClick={async () => {
                    if (!window.confirm(`Delete code ${row.code}?`)) return
                    try {
                      await deleteMutation.mutateAsync(row.id)
                      toast.success(`Deleted ${row.code}.`)
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'Could not delete code.')
                    }
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent
          title={editing?.id ? 'Edit HSN / SAC Code' : 'Add HSN / SAC Code'}
          description="Use 4, 6, or 8 digits. Confirm exact codes with your CA."
        >
          {editing ? (
            <HsnForm
              initial={editing}
              saving={saveMutation.isPending}
              onCancel={() => setEditing(null)}
              onSubmit={async (values) => {
                try {
                  await saveMutation.mutateAsync(values)
                  toast.success('HSN/SAC code saved.')
                  setEditing(null)
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Could not save code.')
                }
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function HsnForm({
  initial,
  saving,
  onCancel,
  onSubmit,
}: {
  initial: Partial<HsnSacCode>
  saving: boolean
  onCancel: () => void
  onSubmit: (v: {
    id?: string
    code: string
    kind: 'hsn' | 'sac'
    category: string
    description: string
    default_gst_rate: string
    needs_ca_confirmation: boolean
    note?: string
  }) => Promise<void>
}) {
  const [code, setCode] = useState(initial.code ?? '')
  const [kind, setKind] = useState<'hsn' | 'sac'>(initial.kind ?? 'hsn')
  const [category, setCategory] = useState(initial.category ?? 'camera')
  const [description, setDescription] = useState(initial.description ?? '')
  const [rate, setRate] = useState(String(initial.default_gst_rate ?? '18.00'))
  const [note, setNote] = useState(initial.note ?? '')
  const [err, setErr] = useState<string | null>(null)

  return (
    <form
      className="space-y-3.5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!/^[0-9]{4,8}$/.test(code.trim())) {
          setErr('Code must be 4 to 8 digits.')
          return
        }
        if (!description.trim()) {
          setErr('Description is required.')
          return
        }
        setErr(null)
        void onSubmit({
          id: initial.id,
          code: code.trim(),
          kind,
          category: category.trim() || 'other',
          description: description.trim(),
          default_gst_rate: rate,
          needs_ca_confirmation: true,
          note: note.trim(),
        })
      }}
    >
      {err ? <AlertBanner variant="danger">{err}</AlertBanner> : null}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>Code *</Label>
          <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} maxLength={8} inputMode="numeric" className="font-mono" />
        </div>
        <div className="space-y-1">
          <Label>Type</Label>
          <NativeSelect value={kind} onChange={(e) => setKind(e.target.value === 'sac' ? 'sac' : 'hsn')}>
            <option value="hsn">HSN (Goods)</option>
            <option value="sac">SAC (Services)</option>
          </NativeSelect>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>Category</Label>
          <NativeSelect value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="camera">Camera</option>
            <option value="dvr_nvr">DVR / NVR</option>
            <option value="hard_disk">Hard disk</option>
            <option value="cable">Cable</option>
            <option value="power_supply">Power supply</option>
            <option value="monitor">Monitor</option>
            <option value="accessory">Accessory</option>
            <option value="installation">Installation</option>
            <option value="amc">AMC</option>
            <option value="other">Other</option>
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label>Default GST %</Label>
          <NativeSelect value={rate} onChange={(e) => setRate(e.target.value)}>
            <option value="0.00">0%</option>
            <option value="5.00">5%</option>
            <option value="18.00">18%</option>
            <option value="40.00">40%</option>
          </NativeSelect>
        </div>
      </div>
      <div className="space-y-1">
        <Label>Description *</Label>
        <Input value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label>CA note (optional)</Label>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save code'}</Button>
      </div>
    </form>
  )
}
