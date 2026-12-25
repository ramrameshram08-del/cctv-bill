import { Save } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { AlertBanner, ErrorState, LoadingCard } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, Label, NativeSelect } from '@/components/ui/form-controls'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/primitives'
import { useDocumentSequences, useUpsertDocumentSequence } from '@/lib/queries'
import { DOC_TYPE_LABELS, type DocType, type DocumentSequence } from '@/lib/types'
import { formatDocSequencePreview, getFyCode } from '@/lib/utils'

const ALL_DOC_TYPES: DocType[] = [
  'invoice',
  'bill_of_supply',
  'quotation',
  'proforma',
  'credit_note',
  'debit_note',
  'delivery_challan',
]

export function NumberSeriesTab() {
  const query = useDocumentSequences()
  const upsert = useUpsertDocumentSequence()
  const currentFy = getFyCode()
  const [selectedFy, setSelectedFy] = useState(currentFy)

  if (query.isLoading) return <LoadingCard lines={6} />
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />

  const seqMap = new Map<string, DocumentSequence>()
  for (const s of query.data ?? []) {
    seqMap.set(`${s.doc_type}:${s.fy_code}`, s)
  }

  const fys = Array.from(new Set([currentFy, ...(query.data ?? []).map((s) => s.fy_code)])).sort().reverse()

  return (
    <div className="space-y-4">
      <AlertBanner variant="info" title="CGST Rule 46 numbering rules">
        Numbers must be <strong>16 characters or fewer</strong> (letters, digits, <code className="font-mono">-</code> and <code className="font-mono">/</code>), consecutive, and unique per financial year (1 April – 31 March). Cancelled numbers are never reused.
      </AlertBanner>

      <div className="flex items-center gap-3">
        <Label htmlFor="seq-fy">Financial Year</Label>
        <NativeSelect
          id="seq-fy"
          value={selectedFy}
          onChange={(e) => setSelectedFy(e.target.value)}
          className="w-36"
        >
          {fys.map((fy) => (
            <option key={fy} value={fy}>
              {fy}
            </option>
          ))}
        </NativeSelect>
      </div>

      <div className="grid gap-3">
        {ALL_DOC_TYPES.map((docType) => {
          const existing = seqMap.get(`${docType}:${selectedFy}`)
          return (
            <SequenceRow
              key={`${docType}:${selectedFy}`}
              docType={docType}
              fyCode={selectedFy}
              initial={
                existing ?? {
                  doc_type: docType,
                  fy_code: selectedFy,
                  prefix:
                    docType === 'invoice'
                      ? 'INV'
                      : docType === 'bill_of_supply'
                        ? 'BOS'
                        : docType === 'quotation'
                          ? 'QT'
                          : docType === 'proforma'
                            ? 'PI'
                            : docType === 'credit_note'
                              ? 'CN'
                              : docType === 'debit_note'
                                ? 'DN'
                                : 'DC',
                  separator: '/',
                  pad_width: 4,
                  next_no: 1,
                  updated_at: '',
                }
              }
              saving={upsert.isPending}
              onSave={async (next) => {
                try {
                  await upsert.mutateAsync(next)
                  toast.success(`${DOC_TYPE_LABELS[docType]} series saved.`)
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Could not save series.')
                }
              }}
            />
          )
        })}
      </div>
    </div>
  )
}

function SequenceRow({
  docType,
  fyCode,
  initial,
  saving,
  onSave,
}: {
  docType: DocType
  fyCode: string
  initial: DocumentSequence
  saving: boolean
  onSave: (val: {
    doc_type: DocType
    fy_code: string
    prefix: string
    separator: '/' | '-'
    pad_width: number
    next_no: number
  }) => Promise<void>
}) {
  const [prefix, setPrefix] = useState(initial.prefix)
  const [separator, setSeparator] = useState<'/' | '-'>(initial.separator)
  const [padWidth, setPadWidth] = useState(initial.pad_width)
  const [nextNo, setNextNo] = useState(initial.next_no)

  const preview = formatDocSequencePreview(prefix.trim().toUpperCase(), separator, fyCode, padWidth, nextNo)
  const tooLong = preview.length > 16
  const badPrefix = !/^[A-Za-z0-9-]{1,6}$/.test(prefix.trim())

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{DOC_TYPE_LABELS[docType]}</CardTitle>
          <CardDescription className="font-mono text-xs tabular-nums">
            Next: <strong className={tooLong ? 'text-[rgb(var(--danger))]' : 'text-[rgb(var(--fg))]'}>{preview}</strong> ({preview.length}/16 chars)
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-5 sm:items-end">
        <div className="space-y-1">
          <Label>Prefix</Label>
          <Input value={prefix} onChange={(e) => setPrefix(e.target.value.toUpperCase())} maxLength={6} className="font-mono uppercase" />
        </div>
        <div className="space-y-1">
          <Label>Separator</Label>
          <NativeSelect value={separator} onChange={(e) => setSeparator(e.target.value === '-' ? '-' : '/')}>
            <option value="/">/ (slash)</option>
            <option value="-">- (dash)</option>
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label>Digits</Label>
          <NativeSelect value={padWidth} onChange={(e) => setPadWidth(Number(e.target.value))}>
            <option value={3}>3 (001)</option>
            <option value={4}>4 (0001)</option>
            <option value={5}>5 (00001)</option>
            <option value={6}>6 (000001)</option>
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label>Next #</Label>
          <Input
            type="number"
            min={1}
            inputMode="numeric"
            value={nextNo}
            onChange={(e) => setNextNo(Math.max(1, Number(e.target.value) || 1))}
          />
        </div>
        <Button
          disabled={saving || tooLong || badPrefix}
          onClick={() =>
            void onSave({
              doc_type: docType,
              fy_code: fyCode,
              prefix: prefix.trim().toUpperCase(),
              separator,
              pad_width: padWidth,
              next_no: nextNo,
            })
          }
        >
          <Save className="h-4 w-4" />
          Save
        </Button>
      </CardContent>
    </Card>
  )
}
