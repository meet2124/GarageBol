import { useEffect, useState } from 'react'
import { AlertTriangle, Car, Check, CircleCheck, Info, Pencil, RotateCcw, ShieldAlert, Trash2, Wrench } from 'lucide-react'
import { brandOf, useVocabulary } from '../../hooks/useVocabulary'
import type { PlateCheck } from '../../hooks/useVoiceJob'
import { api } from '../../services/api'
import { languageInfo } from '../../services/speech'
import type { DraftItem, DraftJob, Issue, ItemKind, Language, RegistrationParse } from '../../types'
import { formatRegistration, itemLabel, rupees } from '../../utils/format'
import { Badge, Button, Card, ConfirmDialog, inputClass, SectionLabel, StatusBadge } from '../layout/ui'

function Field({ label, children, state, icon }: { label: string; children: React.ReactNode; state: 'ok' | 'unsure' | 'missing'; icon?: React.ReactNode }) {
  const ring = state === 'ok' ? 'border-line' : state === 'unsure' ? 'border-wait/60 bg-wait-soft/40' : 'border-bad/60 bg-bad-soft/40'
  return (
    <div className={`rounded-lg border p-3 transition-colors ${ring}`}>
      <dt className="t-label flex items-center justify-between gap-2 text-ink-soft">
        <span className="inline-flex items-center gap-1.5">{icon}{label}</span>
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
    <p role="status" className={`t-small mt-1 font-medium ${res.status === 'valid' ? 'text-ok' : 'text-wait'}`}>
      {res.status === 'valid' ? `Valid: ${res.formatted}` : res.problems.join(' ')}
    </p>
  )
}

const WORK_KIND: Record<string, string> = { part: 'Part', labour: 'Service' }

export function JobPreview({ draft, issues, canConfirm, language, busy, onConfirm, onDiscard, onEdit, plateCheck = null, onAcknowledgePlate = () => undefined, readback }: {
  draft: DraftJob
  issues: Issue[]
  canConfirm: boolean
  language: Language
  busy: boolean
  onConfirm: () => void
  onDiscard: () => void
  onEdit: (patch: Partial<DraftJob>) => void
  /** Set when the vehicle number was rebuilt from spoken words: it must be acknowledged before Confirm works. */
  plateCheck?: PlateCheck | null
  onAcknowledgePlate?: () => void
  /** The spoken read-back of the whole job, shown right above the confirm action. */
  readback?: React.ReactNode
}) {
  const vocab = useVocabulary()
  const [editing, setEditing] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [plate, setPlate] = useState(draft.vehicle_number ?? '')
  const [model, setModel] = useState(draft.vehicle_model ?? '')
  useEffect(() => { setPlate(formatRegistration(draft.vehicle_number)); setModel(draft.vehicle_model ?? '') }, [draft.vehicle_number, draft.vehicle_model])

  const needsCheck = !!plateCheck && !plateCheck.acknowledged
  const blocking = issues.filter((i) => i.severity === 'blocking')
  const notes = issues.filter((i) => i.severity === 'warning' && !(plateCheck && i.code === 'check_registration')) // the number gets its own panel
  const short = languageInfo(language).short
  const plateBad = blocking.some((i) => i.code.includes('registration'))
  const complaints = draft.items.filter((i) => i.kind === 'issue')
  const work = draft.items.filter((i) => i.kind !== 'issue')
  const brand = brandOf(vocab, draft.vehicle_model)
  const confirmDisabled = !canConfirm || busy || needsCheck

  const row = (it: DraftItem) => {
    const n = draft.items.indexOf(it)
    return (
      <li key={`${it.key}-${n}`} className="flex items-center gap-2 px-3 py-2">
        <span className="flex-1 text-sm font-medium">{itemLabel(it)}{it.quantity > 1 && <span className="ml-1.5 text-ink-soft">× {it.quantity}</span>}</span>
        {it.kind !== 'issue' && <Badge>{WORK_KIND[it.kind] ?? it.kind}</Badge>}
        {it.unit_price != null && <span className="t-small tabular-nums text-ink-soft">{rupees(it.unit_price)}</span>}
        <button aria-label={`Remove ${it.name}`} className="rounded-md p-1.5 text-ink-soft transition hover:bg-bad-soft hover:text-bad" onClick={() => onEdit({ items: draft.items.filter((_, i) => i !== n) })}>
          <Trash2 size={15} />
        </button>
      </li>
    )
  }

  const addable: { group: string; kind: ItemKind; items: { key: string; en: string }[] }[] = vocab
    ? [
        { group: 'Complaints', kind: 'issue', items: vocab.complaints },
        { group: 'Parts', kind: 'part', items: vocab.parts },
        { group: 'Services', kind: 'labour', items: vocab.services },
      ]
    : []
  const addItem = (value: string) => {
    const [kind, key] = value.split('|') as [ItemKind, string]
    const found = addable.flatMap((g) => g.items).find((i) => i.key === key)
    if (found) onEdit({ items: [...draft.items, { key, name: found.en, kind, placement: null, quantity: 1, unit_price: null }] })
  }

  return (
    <Card className="rise border-wait/40 border-t-4">
      <div className="mb-0.5 flex items-center justify-between gap-2">
        <h2 className="t-heading">Job preview</h2>
        <StatusBadge status="draft" />
      </div>
      <p className="t-small mb-4 text-ink-soft">Waiting for your confirmation - nothing is saved until you confirm.</p>

      <dl className="grid gap-2 sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Field label="Vehicle number" icon={<Car size={13} aria-hidden />} state={draft.vehicle_number ? (needsCheck ? 'unsure' : 'ok') : plateBad ? 'unsure' : 'missing'}>
          {draft.vehicle_number ? <span className="plate inline-block whitespace-nowrap rounded-md border-2 border-ink/70 bg-panel px-3 py-0.5 text-[1.5rem] font-bold leading-9">{formatRegistration(draft.vehicle_number)}</span> : <span className="font-semibold text-bad">Missing</span>}
        </Field>
        <Field label="Vehicle" state={draft.vehicle_model ? 'ok' : 'unsure'}>
          {draft.vehicle_model
            ? <span className="t-display break-words">{brand ? <span className="text-ink-soft">{brand} </span> : null}{draft.vehicle_model}</span>
            : <span className="font-medium text-wait">Not recognised</span>}
        </Field>
      </dl>
      <p className="t-small mt-2 text-ink-soft">Customer details are not collected by GarageBol.</p>

      {plateCheck && (
        <div className={`mt-3 rounded-xl border border-l-4 p-3.5 ${plateCheck.acknowledged ? 'border-ok/30 bg-ok-soft' : 'border-wait/40 bg-wait-soft'}`}>
          {plateCheck.acknowledged ? (
            <p className="flex items-center gap-2 text-sm font-semibold text-ok"><CircleCheck size={16} aria-hidden /> Vehicle number checked.</p>
          ) : (
            <>
              <p className="flex items-start gap-2 text-sm font-semibold text-wait"><ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden /> I built this number from spoken words. Please check it before you confirm.</p>
              <label className="mt-2 flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-wait/40 bg-panel px-3 text-sm font-semibold text-ink">
                <input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={false} onChange={onAcknowledgePlate} /> The vehicle number is correct
              </label>
            </>
          )}
        </div>
      )}

      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <div>
          <SectionLabel icon={<AlertTriangle size={13} aria-hidden />}>Complaints</SectionLabel>
          {complaints.length ? <ul className="divide-y divide-line rounded-lg border border-line">{complaints.map(row)}</ul> : <p className="t-small rounded-lg border border-dashed border-line p-3 text-ink-soft">None heard</p>}
        </div>
        <div>
          <SectionLabel icon={<Wrench size={13} aria-hidden />}>Requested work</SectionLabel>
          {work.length ? <ul className="divide-y divide-line rounded-lg border border-line">{work.map(row)}</ul> : <p className="t-small rounded-lg border border-dashed border-line p-3 text-ink-soft">None heard</p>}
        </div>
      </div>
      {draft.items.length === 0 && <p className="mt-2 text-sm font-medium text-bad">Nothing heard yet - say the problem or the work to be done.</p>}

      {addable.length > 0 && (
        <div className="mt-3">
          <label className="sr-only" htmlFor="add-to-job">Add to this job</label>
          <select id="add-to-job" value="" onChange={(e) => e.target.value && addItem(e.target.value)} className={`${inputClass} !min-h-10 sm:max-w-xs`}>
            <option value="">+ Add a complaint, part or service…</option>
            {addable.map((g) => (
              <optgroup key={g.group} label={g.group}>
                {g.items.map((i) => <option key={i.key} value={`${g.kind}|${i.key}`}>{i.en}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
      )}
      <p className="t-small mt-2 text-ink-soft">Prices come from your garage price list when the job is saved; a price GarageBol does not know stays blank for you to set. Nothing is estimated here.</p>

      {(blocking.length > 0 || notes.length > 0) && (
        <ul className="mt-3 space-y-1.5" aria-label="Problems with this draft">
          {[...blocking, ...notes].map((i, n) => {
            const info = i.code === 'memory_correction'
            const Icon = info ? Info : AlertTriangle
            return (
              <li key={`${i.code}-${n}`} className={`flex gap-2 text-sm font-medium ${i.severity === 'blocking' ? 'text-bad' : info ? 'text-brand' : 'text-wait'}`}>
                <Icon size={16} className="mt-0.5 shrink-0" aria-hidden /> {i.message[short]}
              </li>
            )
          })}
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

      {readback}

      {/* On phones the confirm bar stays in reach above the bottom navigation. */}
      <div className="sticky bottom-[4.5rem] z-10 -mx-4 mt-5 border-t border-line bg-panel/95 px-4 py-3 backdrop-blur sm:-mx-5 sm:px-5 md:static md:mx-0 md:rounded-xl md:border md:bg-panel-2/60 md:p-4 md:backdrop-blur-none">
        <div className="grid gap-2">
          <Button variant="success" size="lg" className="w-full !min-h-14 text-[1.0625rem] font-bold shadow-pop" disabled={confirmDisabled} onClick={onConfirm}><Check size={20} strokeWidth={3} /> Yes, confirm &amp; save</Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setEditing((v) => !v)}><Pencil size={15} /> Edit number / model</Button>
            <Button variant="danger" onClick={() => setDiscarding(true)}><RotateCcw size={15} /> Discard draft</Button>
          </div>
        </div>
        {!canConfirm
          ? <p className="t-small mt-2 text-ink-soft">Confirm is disabled until the vehicle number and at least one issue are valid.</p>
          : needsCheck && <p className="t-small mt-2 text-wait">Tick “The vehicle number is correct” to enable Confirm.</p>}
      </div>

      <ConfirmDialog
        open={discarding} title="Discard this job?" confirmLabel="Yes, discard" cancelLabel="Keep editing"
        message="The draft and what was heard are removed from this device. Nothing has been saved."
        onCancel={() => setDiscarding(false)} onConfirm={() => { setDiscarding(false); onDiscard() }}
      />
    </Card>
  )
}
