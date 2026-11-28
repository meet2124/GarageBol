import { useEffect, useState } from 'react'
import { AlertTriangle, Check, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import type { DraftJob, Issue, Language } from '../../types'
import { formatRegistration, itemLabel } from '../../utils/format'
import { Button, Card, StatusBadge } from '../layout/ui'

const LANG_KEY = { 'en-IN': 'en', 'hi-IN': 'hi', 'gu-IN': 'gu' } as const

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
  const short = LANG_KEY[language]

  return (
    <Card className="border-amber-200" >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Job preview</h2>
        <StatusBadge status="draft" />
      </div>

      <dl className="grid grid-cols-2 gap-3">
        <div>
          <dt className="text-xs font-bold uppercase tracking-wide text-ink-soft">Vehicle number</dt>
          <dd className="mt-1 text-xl font-extrabold tracking-wider">
            {draft.vehicle_number ? formatRegistration(draft.vehicle_number) : <span className="text-bad">Missing</span>}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-bold uppercase tracking-wide text-ink-soft">Model</dt>
          <dd className="mt-1 text-xl font-extrabold">{draft.vehicle_model ?? <span className="text-wait">Not recognised</span>}</dd>
        </div>
      </dl>

      <h3 className="mb-1 mt-4 text-xs font-bold uppercase tracking-wide text-ink-soft">Reported issues &amp; work</h3>
      {draft.items.length === 0 ? (
        <p className="text-sm text-bad">Nothing heard yet - say the problem or the work to be done.</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {draft.items.map((it, n) => (
            <li key={`${it.key}-${n}`} className="flex items-center justify-between gap-2 px-3 py-2.5">
              <span className="font-semibold">{itemLabel(it)}</span>
              <span className="text-xs font-medium text-ink-soft">{it.kind === 'issue' ? 'Issue' : it.kind === 'part' ? 'Part' : 'Labour'}</span>
              <button
                aria-label={`Remove ${it.name}`}
                className="rounded-lg p-2 text-ink-soft hover:bg-bad-soft hover:text-bad"
                onClick={() => onEdit({ items: draft.items.filter((_, i) => i !== n) })}
              ><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-ink-soft">Part prices are filled in from the garage price list when the job is saved; unknown prices stay blank for you to set.</p>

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
        <form
          className="mt-4 grid gap-3 rounded-xl bg-surface p-3 sm:grid-cols-2"
          onSubmit={(e) => { e.preventDefault(); onEdit({ vehicle_number: plate.trim() || null, vehicle_model: model.trim() || null }); setEditing(false) }}
        >
          <label className="text-sm font-semibold">Vehicle number
            <input value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="GJ 05 AB 1234" className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-white px-3 uppercase" />
          </label>
          <label className="text-sm font-semibold">Model
            <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Activa" className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-white px-3" />
          </label>
          <Button type="submit" className="sm:col-span-2">Apply &amp; re-check</Button>
        </form>
      )}

      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <Button variant="success" disabled={!canConfirm || busy} onClick={onConfirm}><Check size={20} /> Yes, confirm &amp; save</Button>
        <Button variant="secondary" onClick={() => setEditing((v) => !v)}><Pencil size={18} /> Edit number / model</Button>
        <Button variant="danger" onClick={onDiscard}><RotateCcw size={18} /> Discard draft</Button>
      </div>
      {!canConfirm && <p className="mt-2 text-xs text-ink-soft">Confirm is disabled until the vehicle number and at least one issue are valid.</p>}
    </Card>
  )
}
