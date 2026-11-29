import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CheckCircle2, FileText, History, PlayCircle, Save } from 'lucide-react'
import { RepairItemsEditor, type Row } from '../components/jobs/RepairItemsEditor'
import { Button, Card, Notice, PageHeader, SectionLabel, Spinner, StatusBadge } from '../components/layout/ui'
import { api } from '../services/api'
import type { Job, PriceItem } from '../types'
import { formatDateTime, formatRegistration } from '../utils/format'

const toRows = (job: Job): Row[] =>
  job.items.map((i) => ({ id: i.id, name: i.name, kind: i.kind, placement: i.placement, quantity: i.quantity, unit_price: i.unit_price, catalog_key: i.catalog_key }))

export default function JobDetailPage() {
  const { id } = useParams()
  const [job, setJob] = useState<Job | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [notes, setNotes] = useState('')
  const [prices, setPrices] = useState<PriceItem[]>([])
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)

  const apply = (j: Job) => { setJob(j); setRows(toRows(j)); setNotes(j.notes); setDirty(false) }
  const load = useCallback(() => {
    setError(null)
    Promise.all([api.getJob(id!), api.priceList()]).then(([j, p]) => { apply(j); setPrices(p) }).catch((e: Error) => setError(e.message))
  }, [id])
  useEffect(load, [load])

  if (error && !job) return <Notice action={<Button variant="secondary" size="sm" onClick={load}>Retry</Button>}>{error}</Notice>
  if (!job) return <Spinner />

  const locked = job.status === 'completed'
  const run = async (fn: () => Promise<Job>, message: string) => {
    setBusy(true); setError(null); setFlash(null)
    try { apply(await fn()); setFlash(message) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const saveBody = () => ({ notes, items: rows })
  const save = () => run(() => api.updateJob(job.id, saveBody()), 'Changes saved.')
  const start = () => run(() => api.updateJob(job.id, { ...saveBody(), status: 'in_progress' }), 'Work started.')
  const complete = () => run(async () => {
    if (dirty) await api.updateJob(job.id, saveBody())
    return api.completeJob(job.id)
  }, 'Job marked completed.')

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        crumbs={[{ label: 'All jobs', to: '/jobs' }, { label: job.job_number }]}
        title={formatRegistration(job.vehicle_number)}
        subtitle={`${job.vehicle_model ?? 'Model not recorded'} · ${job.job_number} · ${formatDateTime(job.created_at)}`}
        action={<StatusBadge status={job.status} />}
      />
      {job.is_demo && <div className="mb-3"><Notice tone="info">This is demo data, loaded so you can try the app.</Notice></div>}
      {error && <div className="mb-3"><Notice onDismiss={() => setError(null)}>{error}</Notice></div>}
      {flash && <div className="mb-3"><Notice tone="ok" onDismiss={() => setFlash(null)}>{flash}</Notice></div>}

      <div className="mb-4 flex flex-wrap gap-2">
        <Link to={`/vehicles/${job.vehicle_number}`} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-4 text-sm font-medium hover:bg-panel-2"><History size={16} /> Service history</Link>
        <Link to={`/jobs/${job.id}/bill`} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-4 text-sm font-medium hover:bg-panel-2"><FileText size={16} /> Estimate &amp; invoice</Link>
      </div>

      <div className="mb-4 grid gap-4 md:grid-cols-2">
        <Card>
          <SectionLabel>Vehicle</SectionLabel>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-xs text-ink-soft">Registration</dt><dd className="plate text-base font-semibold">{formatRegistration(job.vehicle_number)}</dd></div>
            <div><dt className="text-xs text-ink-soft">Model</dt><dd className="text-base font-semibold">{job.vehicle_model ?? 'Not recorded'}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-ink-soft">Customer name and phone are not collected by GarageBol.</p>
          {job.transcript && job.transcript !== '(demo data)' && (
            <div className="mt-3 border-t border-line pt-3"><p className="text-xs font-semibold uppercase tracking-wider text-ink-soft">Original words</p><p className="mt-1 text-sm italic">“{job.transcript}”</p></div>
          )}
        </Card>
        <Card>
          <SectionLabel>Timeline</SectionLabel>
          <ol className="relative space-y-3 border-l border-line pl-4 text-sm">
            <li><span className="absolute -left-[5px] mt-1.5 h-2 w-2 rounded-full bg-brand" /><b className="font-medium">Confirmed</b><br /><span className="text-xs text-ink-soft">{formatDateTime(job.created_at)}</span></li>
            {job.status === 'in_progress' && <li><span className="absolute -left-[5px] mt-1.5 h-2 w-2 rounded-full bg-wait" /><b className="font-medium">Work in progress</b><br /><span className="text-xs text-ink-soft">Updated {formatDateTime(job.updated_at)}</span></li>}
            {job.completed_at && <li><span className="absolute -left-[5px] mt-1.5 h-2 w-2 rounded-full bg-ok" /><b className="font-medium">Completed</b><br /><span className="text-xs text-ink-soft">{formatDateTime(job.completed_at)}</span></li>}
          </ol>
        </Card>
      </div>

      <Card className="mb-4">
        <h2 className="mb-3 text-base font-semibold">Repairs &amp; parts</h2>
        <RepairItemsEditor rows={rows} onChange={(r) => { setRows(r); setDirty(true) }} priceList={prices} readOnly={locked} />
        <label className="mt-4 block text-sm font-semibold">Notes
          <textarea value={notes} disabled={locked} onChange={(e) => { setNotes(e.target.value); setDirty(true) }} rows={2} className="mt-1 w-full rounded-xl border border-line p-3 font-normal disabled:bg-surface" />
        </label>
      </Card>

      {locked ? (
        <Notice tone="ok">Completed {job.completed_at ? formatDateTime(job.completed_at) : ''}. Completed jobs are locked so the invoice cannot change.</Notice>
      ) : (
        <div className="grid gap-2 sm:grid-cols-3">
          <Button variant="secondary" disabled={!dirty || busy} onClick={() => void save()}><Save size={18} /> Save changes</Button>
          {job.status === 'confirmed' && <Button variant="secondary" disabled={busy} onClick={() => void start()}><PlayCircle size={18} /> Start work</Button>}
          <Button variant="success" disabled={busy} onClick={() => void complete()}><CheckCircle2 size={18} /> Mark completed</Button>
        </div>
      )}
    </div>
  )
}
