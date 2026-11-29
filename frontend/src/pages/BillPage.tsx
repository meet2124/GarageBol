import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Download, FileCheck2 } from 'lucide-react'
import { EstimateView } from '../components/billing/EstimateView'
import { Card, Notice, PageHeader, Spinner } from '../components/layout/ui'
import { api, pdfUrl } from '../services/api'
import type { Estimate } from '../types'
import { formatRegistration } from '../utils/format'

export default function BillPage() {
  const { id } = useParams()
  const [est, setEst] = useState<Estimate | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { api.estimate(id!).then(setEst).catch((e: Error) => setError(e.message)) }, [id])

  if (error) return <Notice>{error}</Notice>
  if (!est) return <Spinner />
  const btn = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 font-semibold'
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader crumbs={[{ label: 'All jobs', to: '/jobs' }, { label: est.job_number, to: `/jobs/${est.job_id}` }, { label: est.is_final_invoice ? 'Invoice' : 'Estimate' }]} title={est.is_final_invoice ? 'Invoice' : 'Estimate'} subtitle={`${est.garage_name} · ${est.job_number} · ${est.vehicle_model ?? 'Vehicle'} ${formatRegistration(est.vehicle_number)}`} />
      {est.prices_are_demo && <div className="mb-3"><Notice tone="info">Prices come from the demonstration price list - not market rates. Edit them in Settings.</Notice></div>}
      {est.blocked_reason && <div className="mb-3"><Notice tone="warn">{est.blocked_reason} {!est.is_final_invoice && 'A final invoice can only be issued for a completed, fully priced job.'}</Notice></div>}
      <Card className="mb-4"><EstimateView est={est} /></Card>
      <div className="grid gap-2 sm:grid-cols-2">
        <a href={pdfUrl(est.job_id, 'estimate')} className={`${btn} border border-line bg-panel`}><Download size={18} /> Download estimate PDF</a>
        {est.is_final_invoice
          ? <a href={pdfUrl(est.job_id, 'invoice')} className={`${btn} bg-ok text-on-ok`}><FileCheck2 size={18} /> Download invoice PDF</a>
          : <span aria-disabled className={`${btn} cursor-not-allowed bg-slate-200 text-slate-500`}><FileCheck2 size={18} /> Invoice unavailable</span>}
      </div>
      <p className="mt-4 text-center text-sm"><Link to={`/jobs/${est.job_id}`} className="font-semibold text-brand">Back to job</Link></p>
    </div>
  )
}
