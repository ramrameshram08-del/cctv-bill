import { useQueryClient } from '@tanstack/react-query'
import { CalendarCheck2, Camera, Plus, Wrench } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { EmptyState, LoadingCard } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { Input, Label, NativeSelect, Textarea } from '@/components/ui/form-controls'
import { Dialog, DialogContent, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlays'
import { Badge, Card, CardContent } from '@/components/ui/primitives'
import { dk, useAmcContracts, useAmcVisits, useComplaintTickets, useCustomers, useInstallationJobs } from '@/lib/data-hooks'
import { compressImage } from '@/lib/image-compress'
import { requireSupabase } from '@/lib/supabase'
import { formatDateIN, formatINR } from '@/lib/utils'

export function JobsAmcPage() {
  const qc = useQueryClient()
  const customersQ = useCustomers()
  const jobsQ = useInstallationJobs()
  const amcsQ = useAmcContracts()
  const visitsQ = useAmcVisits()
  const ticketsQ = useComplaintTickets()

  const [jobOpen, setJobOpen] = useState(false)
  const [amcOpen, setAmcOpen] = useState(false)
  const [ticketOpen, setTicketOpen] = useState(false)
  const [uploadingJobId, setUploadingJobId] = useState<string | null>(null)
  const [photoJobId, setPhotoJobId] = useState<string | null>(null)
  const [photoUrls, setPhotoUrls] = useState<{ id: string; url: string }[]>([])
  const [amcVisitsId, setAmcVisitsId] = useState<string | null>(null)
  const [nowMs] = useState(() => new Date().setHours(0, 0, 0, 0))

  const openJobPhotos = async (jobId: string) => {
    setPhotoJobId(jobId)
    setPhotoUrls([])
    const sb = requireSupabase()
    const { data, error } = await sb.from('job_photos').select('id, storage_path').eq('job_id', jobId)
    if (error) {
      toast.error(error.message)
      return
    }
    const items: { id: string; url: string }[] = []
    for (const row of data ?? []) {
      const signed = await sb.storage.from('job-photos').createSignedUrl(row.storage_path, 3600)
      if (signed.data?.signedUrl) items.push({ id: row.id, url: signed.data.signedUrl })
    }
    setPhotoUrls(items)
  }

  const customers = customersQ.data ?? []
  const custMap = new Map(customers.map((c) => [c.id, c.name]))
  const jobs = jobsQ.data ?? []
  const amcs = amcsQ.data ?? []
  const visits = visitsQ.data ?? []
  const tickets = ticketsQ.data ?? []

  const uploadJobPhoto = async (jobId: string, file: File | undefined) => {
    if (!file) return
    setUploadingJobId(jobId)
    try {
      const compressed = await compressImage(file, { maxWidth: 1280, maxHeight: 1280, quality: 0.78 })
      const path = `jobs/${jobId}/${crypto.randomUUID()}.${compressed.ext}`
      const sb = requireSupabase()
      const up = await sb.storage.from('job-photos').upload(path, compressed.blob, { contentType: compressed.mimeType })
      if (up.error) throw up.error
      const db = await sb.from('job_photos').insert({ job_id: jobId, storage_path: path, size_bytes: compressed.blob.size })
      if (db.error) throw db.error
      toast.success('Photo compressed & uploaded.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Photo upload failed.')
    } finally {
      setUploadingJobId(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Jobs, AMC &amp; Tickets</h1>
          <p className="text-sm text-[rgb(var(--fg-muted))]">Installation jobs with compressed site photos, AMC visit schedules, renewals, and complaints.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setTicketOpen(true)}>+ Ticket</Button>
          <Button variant="outline" onClick={() => setAmcOpen(true)}>+ AMC</Button>
          <Button onClick={() => setJobOpen(true)}><Plus className="h-4 w-4" />New Job</Button>
        </div>
      </div>

      <Tabs defaultValue="jobs" className="space-y-4">
        <TabsList>
          <TabsTrigger value="jobs">Jobs ({jobs.length})</TabsTrigger>
          <TabsTrigger value="amc">AMC ({amcs.length})</TabsTrigger>
          <TabsTrigger value="tickets">Tickets ({tickets.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="jobs">
          {jobsQ.isLoading ? (
            <LoadingCard lines={4} />
          ) : jobs.length === 0 ? (
            <EmptyState icon={<Wrench className="h-6 w-6" />} title="No installation jobs" description="Schedule site installations, assign technicians, and upload compressed photos." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {jobs.map((j) => (
                <Card key={j.id}>
                  <CardContent className="space-y-2 pt-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{j.title}</p>
                        <p className="text-xs text-[rgb(var(--fg-muted))]">{custMap.get(j.customer_id) ?? 'Customer'} · {j.technician_name || 'Unassigned'}</p>
                      </div>
                      <Badge variant={j.status === 'completed' ? 'success' : 'accent'}>{j.status.replace('_', ' ')}</Badge>
                    </div>
                    <p className="text-xs text-[rgb(var(--fg-muted))]">Scheduled: {formatDateIN(j.scheduled_date)}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-[rgb(var(--border))] px-3 text-xs font-medium hover:bg-[rgb(var(--surface-muted))]">
                        <Camera className="h-3.5 w-3.5" />
                        {uploadingJobId === j.id ? 'Uploading…' : 'Add photo'}
                        <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { void uploadJobPhoto(j.id, e.target.files?.[0]); e.target.value = '' }} />
                      </label>
                      <Button size="sm" variant="secondary" onClick={() => void openJobPhotos(j.id)}>
                        View photos
                      </Button>
                      {j.status !== 'completed' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            const { error } = await requireSupabase().from('installation_jobs').update({ status: 'completed', completed_date: new Date().toISOString().slice(0, 10) }).eq('id', j.id)
                            if (error) return toast.error(error.message)
                            void qc.invalidateQueries({ queryKey: dk.jobs })
                            void qc.invalidateQueries({ queryKey: dk.dashboard })
                            toast.success('Job completed.')
                          }}
                        >
                          Complete
                        </Button>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="amc">
          {amcs.length === 0 ? (
            <EmptyState icon={<CalendarCheck2 className="h-6 w-6" />} title="No AMC contracts" description="Create annual maintenance contracts to auto-schedule visits and track renewals." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {amcs.map((a) => {
                const daysLeft = Math.ceil((new Date(`${a.end_date}T00:00:00`).getTime() - nowMs) / 86400000)
                const pendingVisits = visits.filter((v) => v.contract_id === a.id && v.status === 'pending').length
                return (
                  <Card key={a.id}>
                    <CardContent className="space-y-1.5 pt-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold">{custMap.get(a.customer_id) ?? 'Customer'}</p>
                        <Badge variant={daysLeft <= 30 ? 'warning' : 'success'}>{daysLeft <= 30 ? `Renew in ${daysLeft}d` : a.status}</Badge>
                      </div>
                      <p className="text-xs text-[rgb(var(--fg-muted))]">{formatDateIN(a.start_date)} – {formatDateIN(a.end_date)} · {formatINR(a.contract_value)}</p>
                      <div className="flex items-center justify-between pt-1">
                        <p className="text-xs">{pendingVisits} pending visit(s) of {a.visits_per_year}/yr</p>
                        <Button size="sm" variant="outline" onClick={() => setAmcVisitsId(a.id)}>
                          Manage visits
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="tickets">
          {tickets.length === 0 ? (
            <EmptyState icon={<Wrench className="h-6 w-6" />} title="No complaint tickets" description="Log customer service calls and assign technicians." />
          ) : (
            <div className="grid gap-2.5">
              {tickets.map((t) => (
                <Card key={t.id}>
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-4">
                    <div>
                      <p className="font-semibold">{t.title}</p>
                      <p className="text-xs text-[rgb(var(--fg-muted))]">{custMap.get(t.customer_id) ?? 'Customer'} · Priority: {t.priority}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={t.status === 'resolved' || t.status === 'closed' ? 'success' : 'warning'}>{t.status}</Badge>
                      {t.status !== 'resolved' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            const { error } = await requireSupabase().from('complaint_tickets').update({ status: 'resolved', resolved_at: new Date().toISOString() }).eq('id', t.id)
                            if (error) return toast.error(error.message)
                            void qc.invalidateQueries({ queryKey: dk.tickets })
                            toast.success('Ticket resolved.')
                          }}
                        >
                          Resolve
                        </Button>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={jobOpen} onOpenChange={setJobOpen}>
        <DialogContent title="Schedule Installation Job">
          <NewJobForm customers={customers} onDone={() => { void qc.invalidateQueries({ queryKey: dk.jobs }); void qc.invalidateQueries({ queryKey: dk.dashboard }); setJobOpen(false) }} />
        </DialogContent>
      </Dialog>

      <Dialog open={amcOpen} onOpenChange={setAmcOpen}>
        <DialogContent title="New AMC Contract">
          <NewAmcForm customers={customers} onDone={() => { void qc.invalidateQueries({ queryKey: dk.amcs }); void qc.invalidateQueries({ queryKey: dk.amcVisits }); setAmcOpen(false) }} />
        </DialogContent>
      </Dialog>

      <Dialog open={ticketOpen} onOpenChange={setTicketOpen}>
        <DialogContent title="Log Complaint Ticket">
          <NewTicketForm customers={customers} onDone={() => { void qc.invalidateQueries({ queryKey: dk.tickets }); setTicketOpen(false) }} />
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(photoJobId)} onOpenChange={(o) => !o && setPhotoJobId(null)}>
        <DialogContent title="Job Photos">
          {photoUrls.length === 0 ? (
            <p className="py-4 text-center text-sm text-[rgb(var(--fg-muted))]">No photos uploaded for this job yet.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {photoUrls.map((ph) => (
                <a key={ph.id} href={ph.url} target="_blank" rel="noreferrer" className="overflow-hidden rounded-lg border border-[rgb(var(--border))]">
                  <img src={ph.url} alt="Site photo" className="h-36 w-full object-cover" />
                </a>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(amcVisitsId)} onOpenChange={(o) => !o && setAmcVisitsId(null)}>
        <DialogContent title="AMC Visit Schedule">
          <div className="space-y-2">
            {visits
              .filter((v) => v.contract_id === amcVisitsId)
              .map((v) => (
                <div key={v.id} className="flex items-center justify-between gap-2 rounded-lg border border-[rgb(var(--border))] px-3 py-2 text-sm">
                  <span>
                    {formatDateIN(v.scheduled_date)}{' '}
                    <Badge variant={v.status === 'completed' ? 'success' : 'warning'}>{v.status}</Badge>
                  </span>
                  {v.status !== 'completed' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        const { error } = await requireSupabase()
                          .from('amc_visits')
                          .update({ status: 'completed', completed_date: new Date().toISOString().slice(0, 10) })
                          .eq('id', v.id)
                        if (error) return toast.error(error.message)
                        void qc.invalidateQueries({ queryKey: dk.amcVisits })
                        toast.success('Visit marked completed.')
                      }}
                    >
                      Mark done
                    </Button>
                  ) : null}
                </div>
              ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function NewJobForm({ customers, onDone }: { customers: { id: string; name: string }[]; onDone: () => void }) {
  const [customerId, setCustomerId] = useState('')
  const [title, setTitle] = useState('')
  const [tech, setTech] = useState('')
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [busy, setBusy] = useState(false)
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault()
      setBusy(true)
      const { error } = await requireSupabase().from('installation_jobs').insert({ customer_id: customerId, title: title.trim(), technician_name: tech.trim(), scheduled_date: date })
      setBusy(false)
      if (error) return toast.error(error.message)
      toast.success('Job created.')
      onDone()
    }}>
      <div className="space-y-1"><Label>Customer *</Label><NativeSelect value={customerId} onChange={(e) => setCustomerId(e.target.value)} required><option value="">Select…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect></div>
      <div className="space-y-1"><Label>Job Title *</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. 4-camera shop install" required /></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1"><Label>Technician</Label><Input value={tech} onChange={(e) => setTech(e.target.value)} /></div>
        <div className="space-y-1"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
      </div>
      <Button type="submit" className="w-full" disabled={busy}>Save job</Button>
    </form>
  )
}

function NewAmcForm({ customers, onDone }: { customers: { id: string; name: string }[]; onDone: () => void }) {
  const [customerId, setCustomerId] = useState('')
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [endDate, setEndDate] = useState(() => {
    const d = new Date(); d.setFullYear(d.getFullYear() + 1); return d.toISOString().slice(0, 10)
  })
  const [visitsPerYear, setVisitsPerYear] = useState('4')
  const [value, setValue] = useState('0')
  const [busy, setBusy] = useState(false)
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault()
      if (endDate < startDate) return toast.error('End date cannot be before start date.')
      setBusy(true)
      const sb = requireSupabase()
      const { data: contract, error } = await sb.from('amc_contracts').insert({
        customer_id: customerId, start_date: startDate, end_date: endDate,
        visits_per_year: Number(visitsPerYear) || 4, contract_value: value || '0',
      }).select('id').single()
      if (error || !contract) { setBusy(false); return toast.error(error?.message || 'Failed') }
      // Auto-schedule visits evenly across contract year
      const count = Math.max(1, Math.min(12, Number(visitsPerYear) || 4))
      const stepMonths = Math.round(12 / count)
      const visitsRows = Array.from({ length: count }).map((_, i) => {
        const dt = new Date(`${startDate}T00:00:00`)
        dt.setMonth(dt.getMonth() + i * stepMonths)
        return { contract_id: contract.id, scheduled_date: dt.toISOString().slice(0, 10), status: 'pending' }
      })
      const vRes = await sb.from('amc_visits').insert(visitsRows)
      setBusy(false)
      if (vRes.error) return toast.error(`AMC saved, but visits failed: ${vRes.error.message}`)
      toast.success(`AMC created with ${count} scheduled visits.`)
      onDone()
    }}>
      <div className="space-y-1"><Label>Customer *</Label><NativeSelect value={customerId} onChange={(e) => setCustomerId(e.target.value)} required><option value="">Select…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1"><Label>Start Date</Label><Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></div>
        <div className="space-y-1"><Label>End Date</Label><Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1"><Label>Visits / year</Label><Input type="number" min={1} max={12} value={visitsPerYear} onChange={(e) => setVisitsPerYear(e.target.value)} /></div>
        <div className="space-y-1"><Label>Contract Value (₹)</Label><Input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} /></div>
      </div>
      <Button type="submit" className="w-full" disabled={busy}>Create AMC</Button>
    </form>
  )
}

function NewTicketForm({ customers, onDone }: { customers: { id: string; name: string }[]; onDone: () => void }) {
  const [customerId, setCustomerId] = useState('')
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState('normal')
  const [desc, setDesc] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault()
      setBusy(true)
      const { error } = await requireSupabase().from('complaint_tickets').insert({ customer_id: customerId, title: title.trim(), priority, description: desc.trim() })
      setBusy(false)
      if (error) return toast.error(error.message)
      toast.success('Ticket logged.')
      onDone()
    }}>
      <div className="space-y-1"><Label>Customer *</Label><NativeSelect value={customerId} onChange={(e) => setCustomerId(e.target.value)} required><option value="">Select…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect></div>
      <div className="grid grid-cols-[1fr_130px] gap-2">
        <div className="space-y-1"><Label>Issue *</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} required /></div>
        <div className="space-y-1"><Label>Priority</Label><NativeSelect value={priority} onChange={(e) => setPriority(e.target.value)}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></NativeSelect></div>
      </div>
      <div className="space-y-1"><Label>Details</Label><Textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={2} /></div>
      <Button type="submit" className="w-full" disabled={busy}>Log ticket</Button>
    </form>
  )
}
