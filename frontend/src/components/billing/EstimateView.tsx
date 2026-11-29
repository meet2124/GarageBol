import type { Estimate, EstimateLine } from '../../types'
import { rupees } from '../../utils/format'

function Lines({ title, lines }: { title: string; lines: EstimateLine[] }) {
  if (!lines.length) return null
  return (
    <table className="mb-4 w-full text-sm">
      <caption className="mb-1 text-left text-xs font-semibold uppercase tracking-wider text-ink-soft">{title}</caption>
      <thead className="text-left text-xs text-ink-soft"><tr><th className="py-1">Item</th><th className="py-1 text-right">Qty</th><th className="py-1 text-right">Rate</th><th className="py-1 text-right">Amount</th></tr></thead>
      <tbody>
        {lines.map((l, i) => (
          <tr key={i} className="border-t border-line">
            <td className="py-2 font-semibold">{l.name}</td>
            <td className="py-2 text-right">{l.quantity}</td>
            <td className="py-2 text-right">{rupees(l.unit_price)}</td>
            <td className="py-2 text-right font-bold">{rupees(l.line_total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function EstimateView({ est }: { est: Estimate }) {
  return (
    <div>
      {est.reported_issues.length > 0 && <p className="mb-3 text-sm"><b>Reported issues:</b> {est.reported_issues.join(', ')}</p>}
      <Lines title="Parts" lines={est.parts} />
      <Lines title="Labour" lines={est.labour} />
      {!est.parts.length && !est.labour.length && <p className="mb-3 text-sm text-ink-soft">No parts or labour added yet. Add them from the job screen.</p>}
      <dl className="space-y-1 rounded-xl bg-surface p-3 text-sm">
        <div className="flex justify-between"><dt>Parts</dt><dd>{rupees(est.parts_total)}</dd></div>
        <div className="flex justify-between"><dt>Labour</dt><dd>{rupees(est.labour_total)}</dd></div>
        <div className="flex justify-between border-t border-line pt-1 text-lg font-semibold"><dt>Subtotal</dt><dd>{rupees(est.subtotal)}</dd></div>
      </dl>
    </div>
  )
}
