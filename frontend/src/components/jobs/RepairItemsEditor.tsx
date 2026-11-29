import { Minus, Plus, Trash2 } from 'lucide-react'
import type { ItemKind, Placement, PriceItem } from '../../types'
import { rupees } from '../../utils/format'
import { Button } from '../layout/ui'

export interface Row {
  id?: number
  name: string
  kind: ItemKind
  placement: Placement | null
  quantity: number
  unit_price: number | null
  catalog_key: string | null
}

export function totals(rows: Row[]) {
  let parts = 0, labour = 0
  const unpriced: string[] = []
  for (const r of rows) {
    if (r.kind === 'issue') continue
    if (r.unit_price === null) { unpriced.push(r.name); continue }
    if (r.kind === 'part') parts += r.unit_price * r.quantity
    else labour += r.unit_price * r.quantity
  }
  return { parts, labour, subtotal: parts + labour, unpriced }
}

export function RepairItemsEditor({ rows, onChange, priceList, readOnly }: {
  rows: Row[]
  onChange: (rows: Row[]) => void
  priceList: PriceItem[]
  readOnly: boolean
}) {
  const set = (i: number, patch: Partial<Row>) => onChange(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)))
  const t = totals(rows)

  return (
    <div>
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={r.id ?? `new-${i}`} className="rounded-xl border border-line bg-panel p-3">
            <div className="flex items-start gap-2">
              <input
                aria-label={`Name of item ${i + 1}`}
                value={r.name}
                disabled={readOnly}
                onChange={(e) => set(i, { name: e.target.value })}
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-line px-3 font-semibold disabled:bg-transparent disabled:border-transparent"
              />
              {!readOnly && (
                <button aria-label={`Remove ${r.name}`} onClick={() => onChange(rows.filter((_, n) => n !== i))} className="rounded-lg p-3 text-ink-soft hover:bg-bad-soft hover:text-bad">
                  <Trash2 size={18} />
                </button>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <select aria-label={`Type of ${r.name}`} value={r.kind} disabled={readOnly} onChange={(e) => set(i, { kind: e.target.value as ItemKind, unit_price: e.target.value === 'issue' ? null : r.unit_price })} className="min-h-10 rounded-lg border border-line bg-panel px-2 text-sm">
                <option value="issue">Reported issue</option>
                <option value="part">Part</option>
                <option value="labour">Labour</option>
              </select>
              {r.kind !== 'issue' && (
                <>
                  <div className="flex items-center rounded-lg border border-line">
                    <button aria-label={`Decrease quantity of ${r.name}`} disabled={readOnly || r.quantity <= 1} onClick={() => set(i, { quantity: r.quantity - 1 })} className="grid h-10 w-10 place-items-center disabled:opacity-30"><Minus size={16} /></button>
                    <span aria-label={`Quantity of ${r.name}`} className="w-8 text-center font-bold">{r.quantity}</span>
                    <button aria-label={`Increase quantity of ${r.name}`} disabled={readOnly || r.quantity >= 99} onClick={() => set(i, { quantity: r.quantity + 1 })} className="grid h-10 w-10 place-items-center disabled:opacity-30"><Plus size={16} /></button>
                  </div>
                  <label className="flex items-center gap-1 text-sm font-semibold">₹
                    <input
                      aria-label={`Unit price of ${r.name}`}
                      inputMode="numeric"
                      value={r.unit_price ?? ''}
                      placeholder="Price?"
                      disabled={readOnly}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '').slice(0, 7)
                        set(i, { unit_price: digits === '' ? null : Number(digits) })
                      }}
                      className={`min-h-10 w-24 rounded-lg border px-2 ${r.unit_price === null ? 'border-amber-400 bg-wait-soft' : 'border-line'}`}
                    />
                  </label>
                  <span className="ml-auto font-bold">{r.unit_price === null ? <span className="text-wait">Price needed</span> : rupees(r.unit_price * r.quantity)}</span>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>

      {!readOnly && (
        <div className="mt-3">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-ink-soft">Add from price list <span className="font-medium normal-case">(demonstration prices)</span></p>
          <div className="flex flex-wrap gap-2">
            {priceList.map((p) => (
              <button key={p.key} onClick={() => onChange([...rows, { name: p.name, kind: p.kind, placement: null, quantity: 1, unit_price: p.unit_price, catalog_key: null }])}
                className="min-h-10 rounded-full border border-line bg-panel px-3 text-sm font-semibold hover:bg-brand-soft">
                + {p.name} · {rupees(p.unit_price)}
              </button>
            ))}
            <Button variant="ghost" className="min-h-10" onClick={() => onChange([...rows, { name: 'New part', kind: 'part', placement: null, quantity: 1, unit_price: null, catalog_key: null }])}>
              <Plus size={16} /> Custom item
            </Button>
          </div>
        </div>
      )}

      <dl className="mt-4 space-y-1 rounded-xl bg-surface p-3 text-sm">
        <div className="flex justify-between"><dt>Parts</dt><dd className="font-semibold">{rupees(t.parts)}</dd></div>
        <div className="flex justify-between"><dt>Labour</dt><dd className="font-semibold">{rupees(t.labour)}</dd></div>
        <div className="flex justify-between border-t border-line pt-1 text-base font-semibold"><dt>Subtotal</dt><dd>{rupees(t.subtotal)}</dd></div>
        {t.unpriced.length > 0 && <p className="pt-1 font-semibold text-wait">Price needed for: {t.unpriced.join(', ')}. These are not counted in the subtotal.</p>}
      </dl>
    </div>
  )
}
