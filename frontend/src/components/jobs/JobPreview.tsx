import { useEffect, useState } from 'react'
import { AlertTriangle, Check, CircleCheck, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { api } from '../../services/api'
import { languageInfo } from '../../services/speech'
import type { DraftJob, Issue, Language, RegistrationParse } from '../../types'
import { formatRegistration, itemLabel } from '../../utils/format'
import { Button, Card, inputClass, SectionLabel, StatusBadge } from '../layout/ui'

const KIND: Record<string, string> = { issue: 'Complaint', part: 'Work / part', labour: 'Labour' }

function Field({ label, children, state }: { label: string; children: React.ReactNode; state: 'ok' | 'unsure' | 'missing' }) {
  const ring = state === 'ok' ? 'border-line' : state === 'unsure' ? 'border-wait/60 bg-wait-soft/40' : 'border-bad/60 bg-bad-soft/40'
  return (
    <div className={`rounded-lg border p-3 ${ring}`}>
      <dt className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-ink-soft">
        {label}
        {state === 'ok' && <CircleCheck size={14} className="text-ok" aria-label="Recognised" />}
        {state !== 'ok' && <span className={state === 'missing' ? 'text-bad' : 'text-wait'}>{state === 'missing' ? 'needs input' : 'check this'}</span>}
      </dt>
      <dd className="mt-1">{children}</dd>
    </div>
  )
}

/** Live check of a typed/edited registration number against the server's validator. Never auto-completes anything. */
function RegistrationHint({ text }: { text: string }) {
  const [res, setRes] = useState<RegistrationParse | null>(null)
  useEffect(() => {
    if (!text.trim() || typeof api.parseRegistration !== 'function') { setRes(null); return }
    let live = true
    const t = window.setTimeout(() => { api.parseRegistration(text).then((r) => live && setRes(r)).catch(() => live && setRes(null)) }, 250)
    return () => { live = false; window.clearTimeout(t) }
  }, [text])
  if (!res) return null
  return (
    <p role="status" className={`mt-1 text-xs font-medium ${res.status === 'valid' ? 'text-ok' : 'text-wait'}`}>
      {res.status === 'valid' ? `Valid: ${res.formatted}` : res.problems.join(' ')}
    </p>
  )
}

export function JobPreview({ draft, issues, canConfirm, language, busy, onConfirm, onDiscard, onEdit }: {
  draft: DraftJob
  issues: Issue[]
  canConfirm: boolean
  language: Language
  busy: boolean
  onConfirm: () => void
  onDiscard: () => void
  onEdit: (patch: Partial<DraftJob>) => void
}) {
  const [editing, setEditing] = useState(false)
  const [plate, setPlate] = useState(draft.vehicle_number ?? '')
  const [model, setModel] = useState(draft.vehicle_model ?? '')
  useEffect(() => { setPlate(formatRegistration(draft.vehicle_number)); setModel(draft.vehicle_model ?? '') }, [draft.vehicle_number, draft.vehicle_model])

  const blocking = issues.filter((i) => i.severity === 'blocking')
  const warnings = issues.filter((i) => i.severity === 'warning')
  const short = languageInfo(language).short
  const plateBad = blocking.some((i) => i.code.includes('registration'))
  const complaints = draft.items.filter((i) => i.kind === 'issue')
  const work = draft.items.filter((i) => i.kind !== 'issue')

  const row = (it: (typeof draft.items)[number]) => {
    const n = draft.items.indexOf(it)
    return (
      <li key={`${it.key}-${n}`} className="flex items-center gap-2 px-3 py-2">
        <span className="flex-1 text-sm font-medium">{itemLabel(it)}</span>
        <span className="text-xs text-ink-soft">{KIND[it.kind]}</span>
        <button aria-label={`Remove ${it.name}`} className="rounded-md p-1.5 text-ink-soft hover:bg-bad-soft hover:text-bad" onClick={() => onEdit({ items: draft.items.filter((_, i) => i !== n) })}>
          <Trash2 size={15} />
        </button>
      </li>
    )
  }

  return (
    <Card className="rise border-wait/40">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Job preview</h2>
        <StatusBadge status="draft" />
      </div>

      <dl className="grid gap-2 sm:grid-cols-2">
        <Field label="Vehicle number" state={draft.vehicle_number ? 'ok' : plateBad ? 'unsure' : 'missing'}>
          {draft.vehicle_number ? <span className="plate text-xl font-semibold">{formatRegistration(draft.vehicle_number)}</span> : <span className="font-semibold text-bad">Missing</span>}
        </Field>
        <Field label="Model" state={draft.vehicle_model ? 'ok' : 'unsure'}>
          {draft.vehicle_model ? <span className="text-xl font-semibold">{draft.vehicle_model}</span> : <span className="font-medium text-wait">Not recognised</span>}
        </Field>
      </dl>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <SectionLabel>Complaints</SectionLabel>
          {complaints.length ? <ul className="divide-y divide-line rounded-lg border border-line">{complaints.map(row)}</ul> : <p className="rounded-lg border border-dashed border-line p-3 text-sm text-ink-soft">None heard</p>}
        </div>
        <div>
          <SectionLabel>Requested work</SectionLabel>
          {work.length ? <ul className="divide-y divide-line rounded-lg border border-line">{work.map(row)}</ul> : <p className="rounded-lg border border-dashed border-line p-3 text-sm text-ink-soft">None heard</p>}
        </div>
      </div>
      {draft.items.length === 0 && <p className="mt-2 text-sm text-bad">Nothing heard yet - say the problem or the work to be done.</p>}
      <p className="mt-2 text-xs text-ink-soft">Part prices come from the garage price list when the job is saved; unknown prices stay blank for you to set.</p>

      {(blocking.length > 0 || warnings.length > 0) && (
        <ul className="mt-3 space-y-1.5" aria-label="Problems with this draft">
          {[...blocking, ...warnings].map((i) => (
            <li key={i.code} className={`flex gap-2 text-sm font-medium ${i.severity === 'blocking' ? 'text-bad' : 'text-wait'}`}>
              <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {i.message[short]}
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <form className="mt-4 grid gap-3 rounded-lg bg-panel-2 p-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); onEdit({ vehicle_number: plate.trim() || null, vehicle_model: model.trim() || null }); setEditing(false) }}>
          <label className="text-sm font-medium">Vehicle number
            <input value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="GJ 05 AB 1234" className={`${inputClass} plate mt-1 uppercase`} autoCapitalize="characters" />
            <RegistrationHint text={plate} />
          </label>
          <label className="text-sm font-medium">Model
            <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Activa" className={`${inputClass} mt-1`} />
          </label>
          <Button type="submit" className="sm:col-span-2">Apply &amp; re-check</Button>
        </form>
      )}

      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <Button variant="success" disabled={!canConfirm || busy} onClick={onConfirm}><Check size={18} /> Yes, confirm &amp; save</Button>
        <Button variant="secondary" onClick={() => setEditing((v) => !v)}><Pencil size={16} /> Edit number / model</Button>
        <Button variant="danger" onClick={onDiscard}><RotateCcw size={16} /> Discard draft</Button>
      </div>
      {!canConfirm && <p className="mt-2 text-xs text-ink-soft">Confirm is disabled until the vehicle number and at least one issue are valid.</p>}
    </Card>
  )
}
